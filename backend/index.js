import express from 'express';
import { calculateCO, prepareSubject } from './coAttainment.js';
import cors from 'cors';
import multer from 'multer';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const upload = multer({ dest: path.join(__dirname, 'uploads') });

app.use(cors());
app.use('/api/ledgers', express.json({ limit: '8mb' }));
app.use(express.json());

const uploadsDir = path.join(__dirname, 'uploads');
const generatedDir = path.join(__dirname, '..', 'generated');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(generatedDir)) fs.mkdirSync(generatedDir, { recursive: true });

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'gradexpert_db',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

async function ensureColumn(table, column, definition) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (rows.length === 0) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function ensureIndex(table, indexName, definition) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName]
  );
  if (rows.length === 0) {
    await pool.query(`ALTER TABLE ${table} ADD ${definition}`);
  }
}

async function ensureForeignKey(table, constraintName, definition) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
    [table, constraintName]
  );
  if (rows.length === 0) {
    await pool.query(`ALTER TABLE ${table} ADD CONSTRAINT ${constraintName} ${definition}`);
  }
}

async function ensureStudentLedgerUniqueness() {
  const [seatIndexes] = await pool.query(
    `SELECT INDEX_NAME, NON_UNIQUE, COUNT(*) AS column_count
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'students'
       AND INDEX_NAME IN (
         SELECT INDEX_NAME FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'students' AND COLUMN_NAME = 'seat_no'
       )
     GROUP BY INDEX_NAME, NON_UNIQUE`,
  );
  for (const index of seatIndexes) {
    if (index.NON_UNIQUE === 0 && index.INDEX_NAME !== 'PRIMARY' && Number(index.column_count) === 1) {
      await pool.query(`ALTER TABLE students DROP INDEX ${index.INDEX_NAME}`);
    }
  }
  await ensureIndex('students', 'unique_student_ledger', 'UNIQUE INDEX unique_student_ledger (upload_id, seat_no)');
}

async function ensureSubjectCodeUniqueness() {
  const [legacyIndexes] = await pool.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subjects'
       AND INDEX_NAME = 'unique_subject' AND NON_UNIQUE = 0
     GROUP BY INDEX_NAME`
  );
  if (legacyIndexes.length > 0) {
    await pool.query('ALTER TABLE subjects DROP INDEX unique_subject');
  }
  await ensureIndex(
    'subjects',
    'unique_subject_code',
    'UNIQUE INDEX unique_subject_code (name, code, branch_id, semester)'
  );
}

async function ensureAnalyticsSchema() {
  await ensureColumn('ledger_uploads', 'file_hash', 'CHAR(64) NULL');
  await ensureColumn('ledger_uploads', 'examination_session', 'VARCHAR(100) NULL');
  await ensureColumn('ledger_uploads', 'semester_confidence', "VARCHAR(20) DEFAULT 'missing'");
  await ensureColumn('ledger_uploads', 'unknown_count', 'INT DEFAULT 0');
  await ensureColumn('subjects', 'code', 'VARCHAR(50) NULL');
  await ensureColumn('students', 'prn', 'VARCHAR(50) NULL');
  await ensureColumn('marks', 'external_components', 'JSON NULL');
  await ensureColumn('marks', 'status', "VARCHAR(20) DEFAULT 'Unknown'");
  await ensureColumn('marks', 'ledger_id', 'INT NULL');
  const [marksColumns] = await pool.query(
    `SELECT IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'marks' AND COLUMN_NAME = 'marks_obtained'`
  );
  if (marksColumns.length > 0 && marksColumns[0].IS_NULLABLE === 'NO') {
    await pool.query('ALTER TABLE marks MODIFY COLUMN marks_obtained FLOAT NULL');
  }

  await ensureIndex('ledger_uploads', 'idx_ledger_semester', 'INDEX idx_ledger_semester (semester)');
  await ensureIndex('ledger_uploads', 'idx_ledger_academic_year', 'INDEX idx_ledger_academic_year (academic_year)');
  const [legacyHashIndex] = await pool.query(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_uploads'
       AND INDEX_NAME = 'unique_ledger_hash' LIMIT 1`
  );
  if (legacyHashIndex.length) {
    await pool.query('ALTER TABLE ledger_uploads DROP INDEX unique_ledger_hash');
  }
  await ensureIndex('subjects', 'idx_subject_code', 'INDEX idx_subject_code (code)');
  await ensureSubjectCodeUniqueness();
  await ensureIndex('students', 'idx_student_prn', 'INDEX idx_student_prn (prn)');
  await ensureIndex('students', 'idx_student_upload_status', 'INDEX idx_student_upload_status (upload_id, status)');
  await ensureIndex('marks', 'idx_marks_subject_status', 'INDEX idx_marks_subject_status (subject_id, status)');
  await ensureForeignKey('marks', 'fk_marks_ledger', 'FOREIGN KEY (ledger_id) REFERENCES ledger_uploads(id) ON DELETE CASCADE');
  await ensureStudentLedgerUniqueness();
}

const analyticsSchemaReady = ensureAnalyticsSchema();
analyticsSchemaReady.catch(error => console.error('Analytics schema migration failed:', error));

async function seedAdmin() {
  try {
    const [rows] = await pool.query('SELECT * FROM users WHERE role = "admin"');
    if (rows.length === 0) {
      const passwordHash = await bcrypt.hash('admin123', 10);
      await pool.query(
        'INSERT INTO users (username, password_hash, role, name, registration_id, institute) VALUES (?, ?, ?, ?, ?, ?)',
        ['admin', passwordHash, 'admin', 'Administrator', 'ADMIN001', 'PICT']
      );
      console.log('Default Admin user initialized: admin / admin123');
    }
  } catch (error) {
    console.error('Error seeding admin user:', error);
  }
}
seedAdmin();

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) return res.status(401).json({ error: 'Access token missing' });

  jwt.verify(token, process.env.JWT_SECRET || 'new-secret-key-2026-v2', (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
};

app.post('/api/auth/register', async (req, res) => {
  const { name, registration_id, institute, department, password } = req.body;
  if (!name || !registration_id || !department || !password) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    
    const [existing] = await pool.query('SELECT * FROM users WHERE username = ?', [registration_id]);
    if (existing.length > 0) {
      return res.status(400).json({ error: 'User with this Registration ID already exists' });
    }

    let branchId = null;
    const [branches] = await pool.query('SELECT id FROM branches WHERE name = ?', [department]);
    if (branches.length > 0) {
      branchId = branches[0].id;
    } else {
      const [insertBranch] = await pool.query('INSERT INTO branches (name) VALUES (?)', [department]);
      branchId = insertBranch.insertId;
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await pool.query(
      'INSERT INTO users (username, password_hash, role, branch_id, name, registration_id, institute) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [registration_id, hashedPassword, 'faculty', branchId, name, registration_id, institute]
    );

    res.status(201).json({ message: 'Successfully registered!' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Missing username or password' });
  }

  try {
    const [users] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
    if (users.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = users[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role, branch_id: user.branch_id },
      process.env.JWT_SECRET || 'new-secret-key-2026-v2',
      { expiresIn: '24h' }
    );

    res.json({
      access_token: token,
      role: user.role,
      name: user.name || 'User'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const [users] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id]);
    if (users.length === 0) return res.status(404).json({ error: 'User not found' });

    const user = users[0];
    let branchName = 'All Branches';
    if (user.branch_id) {
      const [branches] = await pool.query('SELECT name FROM branches WHERE id = ?', [user.branch_id]);
      if (branches.length > 0) branchName = branches[0].name;
    }

    res.json({
      id: user.id,
      username: user.username,
      name: user.name || user.username,
      role: user.role.toUpperCase(),
      branch: branchName,
      created_at: new Date(user.created_at).toISOString().split('T')[0]
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/upload', authenticateToken, upload.single('ledger'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  let connection;
  const reportKey = crypto.randomUUID();
  const stagedReport = path.join(generatedDir, `report_${reportKey}.xlsx`);
  try {
    connection = await pool.getConnection();
    await analyticsSchemaReady;
    await connection.beginTransaction();

    const fileBuffer = fs.readFileSync(req.file.path);
    const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    const replaceUploadId = String(req.body.replace_upload_id || '').trim();
    if (replaceUploadId && !/^[1-9]\d*$/.test(replaceUploadId)) {
      await connection.rollback();
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Select a valid existing ledger to replace.' });
    }

    if (replaceUploadId) {
      const uploadQuery = req.user.role === 'admin'
        ? 'SELECT id FROM ledger_uploads WHERE id = ? FOR UPDATE'
        : 'SELECT id FROM ledger_uploads WHERE id = ? AND uploaded_by = ? FOR UPDATE';
      const uploadParams = req.user.role === 'admin'
        ? [replaceUploadId]
        : [replaceUploadId, req.user.id];
      const [existingUploads] = await connection.query(uploadQuery, uploadParams);
      if (existingUploads.length === 0) {
        await connection.rollback();
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: 'The selected ledger was not found.' });
      }
    }

    const manualSemester = req.body.semester?.trim();
    const manualAcademicYear = req.body.academic_year?.trim();
    const manualSession = req.body.examination_session?.trim();
    if (manualSemester && !/^[1-8]$/.test(manualSemester)) {
      await connection.rollback();
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Semester must be between 1 and 8.' });
    }

    let uploadId;
    if (replaceUploadId) {
      uploadId = Number(replaceUploadId);
    } else {
      const [uploadInsert] = await connection.query(
        `INSERT INTO ledger_uploads
         (filename, file_hash, uploaded_by, academic_year, semester, examination_session, semester_confidence)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [req.file.originalname, fileHash, req.user.id, manualAcademicYear || null,
         manualSemester || null, manualSession || null, manualSemester ? 'manual' : 'missing']
      );
      uploadId = uploadInsert.insertId;
    }

    const pythonUrl = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:5002';
    const formData = new FormData();
    const blob = new Blob([fileBuffer], { type: req.file.mimetype });
    formData.append('ledger', blob, req.file.originalname);
    formData.append('upload_id', reportKey);

    const pyResponse = await fetch(`${pythonUrl}/parse`, {
      method: 'POST',
      body: formData
    });

    if (!pyResponse.ok) {
      const errorText = await pyResponse.text();
      throw new Error(`Python parser failed: ${errorText}`);
    }

    const pyData = await pyResponse.json();
    const studentsList = pyData.students || [];
    const detected = pyData.metadata || {};
    const semester = manualSemester || detected.semester || null;
    const academicYear = manualAcademicYear || detected.academic_year || null;
    const examinationSession = manualSession || detected.examination_session || null;
    const semesterConfidence = manualSemester ? 'manual' : (detected.semester_confidence || 'missing');

    await connection.query(
      `UPDATE ledger_uploads
       SET filename = ?, file_hash = ?, semester = ?, academic_year = ?, examination_session = ?, semester_confidence = ?
       WHERE id = ?`,
      [req.file.originalname, fileHash, semester, academicYear, examinationSession, semesterConfidence, uploadId]
    );

    if (!studentsList.length) {
      await connection.rollback();
      return res.status(422).json({ error: 'No student results were found in this ledger.' });
    }

    if (replaceUploadId) {
      await connection.query(
        `DELETE marks FROM marks
         INNER JOIN students ON students.id = marks.student_id
         WHERE students.upload_id = ?`,
        [uploadId]
      );
      await connection.query('DELETE FROM students WHERE upload_id = ?', [uploadId]);
    }

    let passCount = 0;
    let failCount = 0;
    let unknownCount = 0;
    let processedCount = 0;
    const branchCache = {};
    const subjectCache = {};

    for (const studentData of studentsList) {
      const branchName = studentData.branch || 'Unknown';
      let branchId = branchCache[branchName];
      if (!branchId) {
        const [branches] = await connection.query('SELECT id FROM branches WHERE name = ?', [branchName]);
        if (branches.length > 0) branchId = branches[0].id;
        else {
          const [insertBranch] = await connection.query('INSERT INTO branches (name) VALUES (?)', [branchName]);
          branchId = insertBranch.insertId;
        }
        branchCache[branchName] = branchId;
      }

      const seatNo = (studentData.seat_no || '').trim();
      if (!seatNo) continue;
      const studentName = studentData.name || 'Unknown';
      const prn = (studentData.prn || '').trim() || null;
      const sgpa = studentData.sgpa != null && Number.isFinite(Number(studentData.sgpa)) &&
        Number(studentData.sgpa) >= 0 && Number(studentData.sgpa) <= 10
        ? Number(studentData.sgpa)
        : null;
      const studentStatus = String(studentData.status || '').toLowerCase();
      const status = studentStatus === 'pass' ? 'Pass' : studentStatus === 'fail' ? 'Fail' : 'Unknown';

      const [studentResult] = await connection.query(
        `INSERT INTO students
         (seat_no, prn, name, branch_id, academic_year, upload_id, sgpa, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           prn = VALUES(prn), name = VALUES(name), branch_id = VALUES(branch_id),
           academic_year = VALUES(academic_year), sgpa = VALUES(sgpa), status = VALUES(status)`,
        [seatNo, prn, studentName, branchId, academicYear, uploadId, sgpa, status]
      );

      let studentId = studentResult.insertId;
      if (!studentId) {
        const [studentRows] = await connection.query(
          'SELECT id FROM students WHERE upload_id = ? AND seat_no = ?',
          [uploadId, seatNo]
        );
        studentId = studentRows[0]?.id;
      }
      if (!studentId) continue;
      processedCount++;
      if (status === 'Pass') passCount++;
      else if (status === 'Fail') failCount++;
      else unknownCount++;

      for (const sub of studentData.subjects_list || []) {
        const subCode = sub.subject_code ? String(sub.subject_code).trim() : null;
        const subName = sub.subject_name ? String(sub.subject_name).trim() : (subCode ? `Subject ${subCode}` : null);
        if (!subName) continue;

        const subjectKey = `${subName}_${subCode || ''}_${branchId}_${semester}`;
        let subjectId = subjectCache[subjectKey];
        if (!subjectId) {
          const [subjectRows] = await connection.query(
            'SELECT id FROM subjects WHERE name = ? AND code <=> ? AND branch_id = ? AND semester = ?',
            [subName, subCode, branchId, Number(semester)]
          );
          if (subjectRows.length > 0) {
            subjectId = subjectRows[0].id;
            await connection.query('UPDATE subjects SET code = COALESCE(code, ?) WHERE id = ?', [subCode, subjectId]);
          } else {
            const [insertSubject] = await connection.query(
              'INSERT INTO subjects (name, code, branch_id, semester) VALUES (?, ?, ?, ?)',
              [subName, subCode, branchId, Number(semester)]
            );
            subjectId = insertSubject.insertId;
          }
          subjectCache[subjectKey] = subjectId;
        }

        let marksObtained = null;
        let maxMarks = 100;
        const marksStr = sub.marks ? String(sub.marks) : '';
        const fraction = marksStr.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
        if (fraction) {
          marksObtained = Number(fraction[1]);
          maxMarks = Number(fraction[2]);
        } else if (/^\d+(?:\.\d+)?$/.test(marksStr)) {
          marksObtained = Number(marksStr);
        }

        const grade = sub.grade ? String(sub.grade).toUpperCase() : '';
        let resultStatus = sub.status || 'Unknown';
        if (!['Pass', 'Fail', 'Unknown'].includes(resultStatus)) resultStatus = 'Unknown';

        await connection.query(
          `INSERT INTO marks
           (student_id, subject_id, marks_obtained, max_marks, grade, status, ledger_id, external_components)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             marks_obtained = VALUES(marks_obtained), max_marks = VALUES(max_marks),
             grade = VALUES(grade), status = VALUES(status), ledger_id = VALUES(ledger_id), external_components = VALUES(external_components)`,
          [studentId, subjectId, marksObtained, maxMarks, grade || null, resultStatus, uploadId, JSON.stringify(sub.external || {})]
        );
      }
    }

    await connection.query(
      'UPDATE ledger_uploads SET total_students = ?, pass_count = ?, fail_count = ?, unknown_count = ? WHERE id = ?',
      [processedCount, passCount, failCount, unknownCount, uploadId]
    );

    await connection.commit();
    fs.renameSync(stagedReport, path.join(generatedDir, `report_${uploadId}.xlsx`));

    res.json({
      message: replaceUploadId
        ? 'Existing ledger reprocessed successfully.'
        : 'File processing completed successfully!',
      upload_id: uploadId,
      reprocessed: Boolean(replaceUploadId),
      students_processed: processedCount,
      unknown_count: unknownCount,
      detected_semester: semester,
      academic_year: academicYear,
      examination_session: examinationSession,
      semester_confidence: semesterConfidence
    });
  } catch (error) {
    await connection?.rollback();
    console.error('Upload processing error:', error);
    res.status(500).json({ error: error.message });
  } finally {
    connection?.release();
    fs.rmSync(req.file.path, { force: true });
    fs.rmSync(stagedReport, { force: true });
  }
});

app.get('/api/history', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    let query = 'SELECT * FROM ledger_uploads ORDER BY upload_date DESC, id DESC';
    let params = [];

    if (req.user.role !== 'admin') {
      query = 'SELECT * FROM ledger_uploads WHERE uploaded_by = ? ORDER BY upload_date DESC, id DESC';
      params = [req.user.id];
    }

    const [uploads] = await pool.query(query, params);
    
    const results = uploads.map(u => {
      const passPerc = u.total_students > 0 ? parseFloat(((u.pass_count / u.total_students) * 100).toFixed(1)) : 0;
      return {
        id: u.id,
        filename: u.filename,
        upload_date: new Date(u.upload_date).toISOString().replace('T', ' ').substring(0, 16),
        academic_year: u.academic_year,
        semester: u.semester,
        total_students: u.total_students,
        pass_percentage: passPerc,
        pass_count: u.pass_count,
        fail_count: u.fail_count,
        unknown_count: u.unknown_count || 0,
        semester: ['detected', 'manual'].includes(u.semester_confidence) ? u.semester : null,
        academic_year: ['detected', 'manual'].includes(u.semester_confidence) ? u.academic_year : null,
        examination_session: ['detected', 'manual'].includes(u.semester_confidence) ? u.examination_session : null,
        semester_confidence: u.semester_confidence
      };
    });

    res.json(results);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/history/:id', authenticateToken, async (req, res) => {
  const uploadId = req.params.id;
  try {
    
    await pool.query('DELETE FROM students WHERE upload_id = ?', [uploadId]);
    await pool.query('DELETE FROM ledger_uploads WHERE id = ?', [uploadId]);

    const excelPath = path.join(generatedDir, `report_${uploadId}.xlsx`);
    if (fs.existsSync(excelPath)) {
      fs.unlinkSync(excelPath);
    }

    res.json({ message: 'Successfully deleted upload history record.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function getActiveUploadId(user, requestedUploadId) {
  if (requestedUploadId && requestedUploadId !== 'undefined' && requestedUploadId !== 'null') {
    const query = user.role === 'admin'
      ? 'SELECT id FROM ledger_uploads WHERE id = ?'
      : 'SELECT id FROM ledger_uploads WHERE id = ? AND uploaded_by = ?';
    const params = user.role === 'admin' ? [requestedUploadId] : [requestedUploadId, user.id];
    const [rows] = await pool.query(
      query,
      params
    );
    return rows.length > 0 ? rows[0].id : null;
  }
  const query = user.role === 'admin'
    ? 'SELECT id FROM ledger_uploads ORDER BY upload_date DESC, id DESC LIMIT 1'
    : 'SELECT id FROM ledger_uploads WHERE uploaded_by = ? ORDER BY upload_date DESC, id DESC LIMIT 1';
  const params = user.role === 'admin' ? [] : [user.id];
  const [rows] = await pool.query(
    query,
    params
  );
  return rows.length > 0 ? rows[0].id : null;
}

app.get('/api/dashboard/stats', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) {
      return res.json({
        totalStudents: 0,
        passPercentage: 0,
        passedStudents: 0,
        failedStudents: 0,
        unknownStudents: 0,
        atktCount: 0,
        collegeTopper: null,
        semester: null,
        academicYear: null,
        examinationSession: null
      });
    }

    const [uploads] = await pool.query('SELECT * FROM ledger_uploads WHERE id = ?', [uploadId]);
    if (uploads.length === 0) return res.status(404).json({ error: 'Record not found' });
    const u = uploads[0];

    const passPerc = u.total_students > 0 ? parseFloat(((u.pass_count / u.total_students) * 100).toFixed(2)) : 0.0;

    const [topperRows] = await pool.query(
      `SELECT s.name, s.sgpa, b.name as branch 
       FROM students s 
       LEFT JOIN branches b ON s.branch_id = b.id 
       WHERE s.upload_id = ? AND s.sgpa IS NOT NULL 
       ORDER BY s.sgpa DESC LIMIT 1`,
      [uploadId]
    );

    const topper = topperRows.length > 0 ? {
      name: topperRows[0].name,
      branch: topperRows[0].branch || 'Unknown',
      percentage: topperRows[0].sgpa
    } : null;

    res.json({
      totalStudents: u.total_students,
      passedStudents: u.pass_count,
      failedStudents: u.fail_count,
      unknownStudents: u.unknown_count || 0,
      passPercentage: passPerc,
      atktCount: 0,
      collegeTopper: topper,
      semester: u.semester,
      academicYear: u.academic_year,
      examinationSession: u.examination_session,
      semesterConfidence: u.semester_confidence
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/branch', authenticateToken, async (req, res) => {
  try {
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) return res.json([]);

    const [branchStats] = await pool.query(
      `SELECT 
        b.name, 
        COUNT(s.id) as total_students,
        SUM(CASE WHEN s.status = 'Pass' THEN 1 ELSE 0 END) as passed_students,
        AVG(s.sgpa) as avg_sgpa
       FROM students s
       JOIN branches b ON s.branch_id = b.id
       WHERE s.upload_id = ?
       GROUP BY b.id`,
      [uploadId]
    );

    const results = [];
    for (const b of branchStats) {
      
      const [topperRows] = await pool.query(
        `SELECT name FROM students 
         WHERE upload_id = ? AND branch_id = (SELECT id FROM branches WHERE name = ?) AND sgpa IS NOT NULL 
         ORDER BY sgpa DESC LIMIT 1`,
        [uploadId, b.name]
      );
      
      const topperName = topperRows.length > 0 ? topperRows[0].name : 'N/A';
      const passed = Number(b.passed_students);
      const total = Number(b.total_students);
      const passPerc = total > 0 ? parseFloat(((passed / total) * 100).toFixed(1)) : 0;
      
      results.push({
        name: b.name,
        passPercentage: passPerc,
        avgMarks: parseFloat(((b.avg_sgpa || 0) * 10).toFixed(1)), 
        topper: topperName
      });
    }

    res.json(results);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/failed', authenticateToken, async (req, res) => {
  try {
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) return res.json([]);

    const [rows] = await pool.query(
      `SELECT s.id, s.seat_no, s.name, b.name AS branch, s.sgpa,
              sub.name AS subject_name, sub.code AS subject_code
       FROM students s JOIN marks m ON m.student_id = s.id
       JOIN subjects sub ON sub.id = m.subject_id
       LEFT JOIN branches b ON b.id = s.branch_id
       WHERE s.upload_id = ? AND UPPER(TRIM(m.grade)) = 'F'
       ORDER BY s.name, s.seat_no, sub.name, sub.code`, [uploadId]
    );
    const students = new Map();
    for (const { subject_name, subject_code, id, ...student } of rows) {
      if (!students.has(id)) students.set(id, { ...student, status: 'Fail', subjects: [] });
      students.get(id).subjects.push({ name: subject_name, code: subject_code });
    }
    res.json([...students.values()].sort((a, b) => b.subjects.length - a.subjects.length));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/merit', authenticateToken, async (req, res) => {
  try {
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) return res.json([]);

    const [rows] = await pool.query(
      `SELECT s.seat_no, s.name, b.name as branch, s.sgpa, s.status 
       FROM students s
       LEFT JOIN branches b ON s.branch_id = b.id
       WHERE s.upload_id = ?
       ORDER BY s.sgpa DESC, s.name, s.seat_no LIMIT 50`,
      [uploadId]
    );

    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/subject-rankings', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) return res.json([]);
    const [rows] = await pool.query(
      `SELECT sub.id, sub.name AS subject, sub.code, b.name AS branch,
              s.seat_no, s.name, m.marks_obtained AS marks, m.max_marks AS maximum,
              UPPER(TRIM(m.grade)) AS grade
       FROM students s JOIN marks m ON m.student_id = s.id
       JOIN subjects sub ON sub.id = m.subject_id
       LEFT JOIN branches b ON b.id = sub.branch_id
       WHERE s.upload_id = ?
       ORDER BY sub.name, sub.code, sub.id, m.marks_obtained DESC, s.name, s.seat_no`, [uploadId]
    );
    const subjects = new Map();
    for (const { id, subject, code, branch, ...student } of rows) {
      if (!subjects.has(id)) subjects.set(id, { id, name: subject, code, branch, students: [] });
      const list = subjects.get(id).students;
      const previous = list[list.length - 1];
      const rank = previous && previous.marks === student.marks ? previous.rank : list.length + 1;
      list.push({ ...student, rank: student.marks === null ? null : rank });
    }
    res.json([...subjects.values()]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function loadCOSubject(req, res, next) {
  try {
    await analyticsSchemaReady;
    const id = await getActiveUploadId(req.user, req.params.ledger);
    if (!id) return res.status(404).json({ error: 'Ledger unavailable.' });
    const [rows] = await pool.query(
      `SELECT sub.name AS subjectName, s.seat_no, s.name, m.external_components
       FROM marks m JOIN students s ON m.student_id = s.id JOIN subjects sub ON m.subject_id = sub.id
       WHERE s.upload_id = ? AND sub.code = ?`, [id, req.params.code]);
    if (!rows.length) return res.status(404).json({ error: 'This subject code was not found in the selected ledger.' });
    req.coSubject = prepareSubject(rows, req.params.code);
    next();
  } catch (error) { res.status(422).json({ error: error.message }); }
}

const coPath = '/api/ledgers/:ledger/subjects/:code/attainment';
app.get(coPath, authenticateToken, loadCOSubject, (req, res) => res.json(req.coSubject));
app.post(coPath, authenticateToken, loadCOSubject, (req, res) => {
  try {
    res.json(calculateCO(req.body.configuration, req.body.records, req.coSubject));
  } catch (error) { res.status(422).json({ error: error.message }); }
});

app.get('/api/analysis/subjects', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) return res.json([]);

    const [rows] = await pool.query(
      `SELECT sub.id, sub.code, sub.name,
              COUNT(m.id) AS total_records,
              SUM(CASE WHEN m.status = 'Pass' THEN 1 ELSE 0 END) AS passed_students,
              SUM(CASE WHEN m.status = 'Fail' THEN 1 ELSE 0 END) AS failed_students,
              SUM(CASE WHEN m.status = 'Unknown' THEN 1 ELSE 0 END) AS unknown_students
       FROM marks m
       JOIN subjects sub ON sub.id = m.subject_id
       JOIN students st ON st.id = m.student_id
       WHERE st.upload_id = ? OR m.ledger_id = ?
       GROUP BY sub.id, sub.code, sub.name
       HAVING total_records > 0
       ORDER BY sub.name`,
      [uploadId, uploadId]
    );

    res.json(rows.map(row => {
      const total = Number(row.total_records || 0);
      const passed = Number(row.passed_students || 0);
      const failed = Number(row.failed_students || 0);
      const unknown = Number(row.unknown_students || 0);
      return {
        subject_code: row.code,
        subject_name: row.name,
        total_students: total,
        passed_students: passed,
        failed_students: failed,
        unknown_students: unknown,
        fail_percentage: total > 0 ? Number(((failed / total) * 100).toFixed(1)) : 0,
        pass_percentage: total > 0 ? Number(((passed / total) * 100).toFixed(1)) : 0
      };
    }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/ledger/details', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const uploadId = await getActiveUploadId(req.user, req.query.upload_id);
    if (!uploadId) return res.json(null);
    const [rows] = await pool.query('SELECT * FROM ledger_uploads WHERE id = ?', [uploadId]);
    if (rows.length === 0) return res.status(404).json({ error: 'Ledger not found' });
    const ledger = rows[0];
    if (!['detected', 'manual'].includes(ledger.semester_confidence)) {
      ledger.semester = null;
      ledger.academic_year = null;
      ledger.examination_session = null;
    }
    res.json(ledger);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/semester-progress', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const query = req.user.role === 'admin'
      ? "SELECT * FROM ledger_uploads WHERE semester IS NOT NULL AND semester_confidence IN ('detected', 'manual') ORDER BY CAST(semester AS UNSIGNED), academic_year, upload_date DESC, id DESC"
      : "SELECT * FROM ledger_uploads WHERE uploaded_by = ? AND semester IS NOT NULL AND semester_confidence IN ('detected', 'manual') ORDER BY CAST(semester AS UNSIGNED), academic_year, upload_date DESC, id DESC";
    const params = req.user.role === 'admin' ? [] : [req.user.id];
    const [rows] = await pool.query(query, params);
    const distinctSemesters = new Map();
    for (const row of rows) {
      const key = `${row.semester}:${row.academic_year || ''}`;
      if (!distinctSemesters.has(key)) distinctSemesters.set(key, row);
    }
    const progressRows = [...distinctSemesters.values()]
      .sort((a, b) => Number(a.semester) - Number(b.semester));

    if (progressRows.length < 2) {
      return res.json({ has_progress: false, message: 'Upload additional semester ledgers to view academic progress.', semesters: [] });
    }

    const semesters = [];
    for (const row of progressRows) {
      const [sgpaRows] = await pool.query(
        `SELECT AVG(sgpa) AS avg_sgpa
         FROM students
         WHERE upload_id = ? AND sgpa IS NOT NULL AND sgpa BETWEEN 0 AND 10`,
        [row.id]
      );
      semesters.push({
        ledger_id: row.id,
        semester: `Semester ${row.semester}${row.academic_year ? ` · ${row.academic_year}` : ''}`,
        academic_year: row.academic_year,
        total_students: row.total_students,
        passed_students: row.pass_count,
        failed_students: row.fail_count,
        pass_percentage: row.total_students > 0
          ? Number(((row.pass_count / row.total_students) * 100).toFixed(1))
          : 0,
        average_sgpa: sgpaRows[0].avg_sgpa == null
          ? null
          : Number(Number(sgpaRows[0].avg_sgpa).toFixed(2))
      });
    }
    res.json({ has_progress: true, semesters });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/semester-comparison', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const rawLedgerIds = typeof req.query.ledger_ids === 'string' ? req.query.ledger_ids : '';
    const requested = rawLedgerIds.split(',')
      .filter(value => /^\d+$/.test(value))
      .map(value => Number(value))
      .filter(value => Number.isSafeInteger(value) && value > 0);
    if (requested.length > 20) {
      return res.status(400).json({ error: 'Compare at most 20 ledgers at a time.' });
    }
    let ledgerIds = requested;
    if (ledgerIds.length === 0) {
      const [latest] = await pool.query(
        req.user.role === 'admin'
          ? "SELECT id FROM ledger_uploads WHERE semester IS NOT NULL AND semester_confidence IN ('detected', 'manual') ORDER BY upload_date DESC, id DESC"
          : "SELECT id FROM ledger_uploads WHERE uploaded_by = ? AND semester IS NOT NULL AND semester_confidence IN ('detected', 'manual') ORDER BY upload_date DESC, id DESC",
        req.user.role === 'admin' ? [] : [req.user.id]
      );
      ledgerIds = latest.map(row => row.id);
    }

    if (ledgerIds.length === 0) return res.json([]);
    const placeholders = ledgerIds.map(() => '?').join(',');
    const ownershipClause = req.user.role === 'admin' ? '' : ' AND l.uploaded_by = ?';
    const queryParams = req.user.role === 'admin' ? ledgerIds : [...ledgerIds, req.user.id];
    const [rows] = await pool.query(
      `SELECT l.*, AVG(st.sgpa) AS average_sgpa
       FROM ledger_uploads l
       LEFT JOIN students st ON st.upload_id = l.id AND st.sgpa IS NOT NULL AND st.sgpa BETWEEN 0 AND 10
       WHERE l.id IN (${placeholders}) AND l.semester_confidence IN ('detected', 'manual')${ownershipClause}
       GROUP BY l.id
       ORDER BY CAST(l.semester AS UNSIGNED), l.academic_year, l.upload_date DESC, l.id DESC`,
      queryParams
    );

    const distinctRows = new Map();
    for (const row of rows) {
      const key = `${row.semester}:${row.academic_year || ''}`;
      if (!distinctRows.has(key)) distinctRows.set(key, row);
    }

    res.json([...distinctRows.values()].map(row => ({
      ledger_id: row.id,
      filename: row.filename,
      semester: `Semester ${row.semester}${row.academic_year ? ` · ${row.academic_year}` : ''}`,
      academic_year: row.academic_year,
      total_students: row.total_students,
      passed_students: row.pass_count,
      failed_students: row.fail_count,
      pass_percentage: row.total_students > 0
        ? Number(((row.pass_count / row.total_students) * 100).toFixed(1))
        : 0,
      average_sgpa: row.average_sgpa == null ? null : Number(Number(row.average_sgpa).toFixed(2))
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/students/:prn/progress', authenticateToken, async (req, res) => {
  try {
    await analyticsSchemaReady;
    const prn = req.params.prn.trim();
    if (!prn) return res.status(400).json({ error: 'PRN is required' });

    const ownershipClause = req.user.role === 'admin' ? '' : ' AND l.uploaded_by = ?';
    const [rows] = await pool.query(
      `SELECT l.id AS ledger_id, l.semester, l.academic_year,
              st.name, st.seat_no, st.sgpa, st.status
       FROM students st
       JOIN ledger_uploads l ON l.id = st.upload_id
       WHERE st.prn = ? AND l.semester_confidence IN ('detected', 'manual')${ownershipClause}
       ORDER BY CAST(l.semester AS UNSIGNED), l.academic_year, l.upload_date, l.id`,
      req.user.role === 'admin' ? [prn] : [prn, req.user.id]
    );
    const terms = new Map();
    for (const row of rows) terms.set(`${row.semester}:${row.academic_year || ''}`, row);
    res.json({
      prn,
      has_progress: terms.size > 1,
      records: [...terms.values()].map(row => ({
        ledger_id: row.ledger_id,
        semester: `Semester ${row.semester}${row.academic_year ? ` · ${row.academic_year}` : ''}`,
        academic_year: row.academic_year,
        name: row.name,
        seat_no: row.seat_no,
        sgpa: row.sgpa,
        status: row.status
      }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/download/report/:id', (req, res) => {
  const uploadId = req.params.id;
  const filePath = path.join(generatedDir, `report_${uploadId}.xlsx`);
  
  if (fs.existsSync(filePath)) {
    res.download(filePath, `Student_Result_Report_${uploadId}.xlsx`);
  } else {
    res.status(404).json({ error: 'Report file not found. Ensure file parsing was processed correctly.' });
  }
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'node-api' });
});

const PORT = process.env.PORT || 5001;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Node Express gateway server active on port ${PORT}`);
});
