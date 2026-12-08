export const ASSIGNMENT_MAX_MARKS = 10;
const TEMPLATE_TITLE = 'COURSE OUTCOME ATTAINMENT';
const STUDENT_HEADERS = ['Sr. No.', 'Roll No', 'Exam Seat No', 'Name of the Student'];
const GROUP_HEADER_ROW = 6;
const COLUMN_HEADER_ROW = 7;
const MAX_MARKS_ROW = 8;
const STUDENT_START_ROW = 9;
const SUBJECT_UA_CODES = { termWork: 'TW', oral: 'OR', practical: 'PR', insem: 'INSEM', endsem: 'ESE' };
export function makeConfiguration(format, assignmentLists, subjectCode, subjectMetadata, levels, weights, academicInfo) {
  const outcomes = assignmentLists.map((assignments, index) => ({
    co: index + 1,
    assignments: assignments.map((assignment) => ({
      key: assignment.id,
      name: assignment.name.trim(),
      maxMarks: ASSIGNMENT_MAX_MARKS
    }))
  }));
  return {
    ledgerId: academicInfo.ledgerId,
    survey: academicInfo.survey,
    formatId: format.id,
    formatTitle: format.title,
    subjectCode,
    subjectName: subjectMetadata?.subjectName || '',
    departmentName: academicInfo.departmentName || subjectMetadata?.departmentName || '',
    institutionName: academicInfo.institutionName || '',
    className: subjectMetadata?.className || '',
    coCount: outcomes.length,
    outcomes,
    components: format.components.map((component) => ({
      ...component,
      sppuCode: SUBJECT_UA_CODES[component.key],
      maxMarks: subjectMetadata?.components?.[component.key]?.maxMarks !== undefined
        && subjectMetadata.components[component.key].maxMarks !== null
        && Number.isFinite(Number(subjectMetadata.components[component.key].maxMarks))
        ? Number(subjectMetadata.components[component.key].maxMarks)
        : null
    })),
    levels: levels.map((level) => ({
      targetedMarks: Number(level.targetedMarks),
      targetedStudents: Number(level.targetedStudents)
    })),
    weights: { ia: Number(weights.ia), ua: Number(weights.ua) }
  };
}

function workbookHeaders(configuration, studentHeaders = STUDENT_HEADERS) {
  return [
    ...studentHeaders,
    ...configuration.outcomes.flatMap((outcome) => outcome.assignments.map((assignment) => assignment.name)),
    ...configuration.components.map((component) => `SPPU ${component.sppuCode}`)
  ];
}

function solidFill(argb) {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

export async function createWorkbook(configuration) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GradeXpert';
  workbook.subject = 'Course Outcome Attainment';
  workbook.title = TEMPLATE_TITLE;

  const worksheet = workbook.addWorksheet('CO Attainment');
  const headers = workbookHeaders(configuration);
  const lastColumn = headers.length;
  const centered = { horizontal: 'center', vertical: 'middle', wrapText: true };
  function mergedInfoRow(rowNumber, value, size, height, background, foreground) {
    worksheet.mergeCells(rowNumber, 1, rowNumber, lastColumn);
    const cell = worksheet.getCell(rowNumber, 1);
    cell.value = value;
    cell.font = { name: 'Calibri', size, bold: true, color: { argb: foreground } };
    cell.fill = solidFill(background);
    cell.alignment = centered;
    worksheet.getRow(rowNumber).height = height;
  }
  mergedInfoRow(1, configuration.institutionName || 'Institution: ______________________________', 18, 38, 'FF183453', 'FFFFFFFF');
  mergedInfoRow(2, `Department: ${configuration.departmentName || '______________________________'}`, 14, 28, 'FFE6EFF8', 'FF203F5E');
  mergedInfoRow(3, `Subject Code: ${configuration.subjectCode}    Subject: ${configuration.subjectName}`, 14, 30, 'FFF3F7FB', 'FF203F5E');
  mergedInfoRow(4, `Class: ${configuration.className || '________________'}    Assessment Format: ${configuration.formatTitle}`, 13, 28, 'FFF3F7FB', 'FF203F5E');
  mergedInfoRow(5, `${TEMPLATE_TITLE} — ${configuration.formatTitle}`, 17, 38, 'FF183453', 'FFFFFFFF');

  worksheet.mergeCells(GROUP_HEADER_ROW, 1, GROUP_HEADER_ROW, STUDENT_HEADERS.length);
  worksheet.getCell(GROUP_HEADER_ROW, 1).value = 'Student Information';
  let column = STUDENT_HEADERS.length + 1;
  configuration.outcomes.forEach((outcome) => {
    const start = column;
    column += outcome.assignments.length;
    worksheet.mergeCells(GROUP_HEADER_ROW, start, GROUP_HEADER_ROW, column - 1);
    worksheet.getCell(GROUP_HEADER_ROW, start).value = `CO${outcome.co}`;
  });
  const uaStart = column;
  column += configuration.components.length;
  worksheet.mergeCells(GROUP_HEADER_ROW, uaStart, GROUP_HEADER_ROW, column - 1);
  worksheet.getCell(GROUP_HEADER_ROW, uaStart).value = 'UA';

  const identityWidths = [14, 18, 24, 42];
  const nameColumn = STUDENT_HEADERS.indexOf('Name of the Student') + 1;
  worksheet.getCell(MAX_MARKS_ROW, nameColumn).value = 'Maximum marks';
  let headerLines = 1;
  headers.forEach((header, index) => {
    const col = index + 1;
    const isStudent = index < STUDENT_HEADERS.length;
    const isExternal = col >= uaStart;
    const width = identityWidths[index] ?? Math.min(48, Math.max(20, header.length + 6));
    worksheet.getColumn(col).width = width;
    headerLines = Math.max(headerLines, Math.ceil(header.length / Math.max(1, width - 7)));
    const headerCell = worksheet.getCell(COLUMN_HEADER_ROW, col);
    headerCell.value = header;
    const maximum = worksheet.getCell(MAX_MARKS_ROW, col);
    if (isExternal) {
      const component = configuration.components[col - uaStart];
      maximum.value = component.maxMarks ?? `SPPU ${component.sppuCode} maximum unavailable`;
    } else if (!isStudent) {
      maximum.value = ASSIGNMENT_MAX_MARKS;
    }
    const groupColor = isStudent ? 'FF335778' : isExternal ? 'FF19635E' : 'FF245796';
    for (const row of [GROUP_HEADER_ROW, COLUMN_HEADER_ROW, MAX_MARKS_ROW]) {
      const cell = worksheet.getCell(row, col);
      const isMaximum = row === MAX_MARKS_ROW;
      cell.fill = solidFill(isMaximum ? 'FFE7EFF6' : groupColor);
      cell.font = { name: 'Calibri', size: row === GROUP_HEADER_ROW ? 15 : 13, bold: true,
        color: { argb: isMaximum ? 'FF203F5E' : 'FFFFFFFF' } };
      cell.alignment = centered;
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFC7D7E4' } } };
    }
  });
  worksheet.getRow(GROUP_HEADER_ROW).height = 32;
  worksheet.getRow(COLUMN_HEADER_ROW).height = Math.min(409, Math.max(42, 21 * headerLines));
  worksheet.getRow(MAX_MARKS_ROW).height = configuration.components.some(c => c.maxMarks === null) ? 58 : 29;

  for (let r = STUDENT_START_ROW; r < STUDENT_START_ROW + 100; r++) {
    const row = worksheet.getRow(r);
    row.height = 27;
    for (let col = 1; col <= lastColumn; col++) {
      const cell = row.getCell(col);
      const assignment = col > STUDENT_HEADERS.length && col < uaStart;
      const editable = col === 2 || col === 3 || assignment;
      if (col === 2 || col === 3) cell.numFmt = '@';
      cell.font = { name: 'Calibri', size: 13, color: { argb: editable ? 'FF174D87' : 'FF263C50' } };
      cell.fill = solidFill(r % 2 ? 'FFFFFFFF' : 'FFF2F7FB');
      cell.alignment = { horizontal: col === nameColumn ? 'left' : 'center', vertical: 'middle', shrinkToFit: true };
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFD2DFEA' } } };
      if (assignment) {
        cell.dataValidation = { type: 'custom', allowBlank: true, showErrorMessage: true,
          formulae: [`OR(UPPER(${cell.address})="AB",AND(ISNUMBER(${cell.address}),${cell.address}>=0,${cell.address}<=10))`],
          error: 'Enter 0–10 or AB.' };
      }
    }
  }
  worksheet.autoFilter = { from: { row: COLUMN_HEADER_ROW, column: 1 }, to: { row: COLUMN_HEADER_ROW, column: lastColumn } };
  worksheet.views = [{ state: 'frozen', xSplit: 1, ySplit: MAX_MARKS_ROW, showGridLines: false, zoomScale: 110 }];

  const configSheet = workbook.addWorksheet('_CO_CONFIG');
  configSheet.state = 'veryHidden';
  const serialized = JSON.stringify(configuration);
  for (let i = 0; i < serialized.length; i += 16000) configSheet.addRow([serialized.slice(i, i + 16000)]);

  return workbook;
}

function readCellValue(cell) {
  const value = cell.value;
  if (value && typeof value === 'object' && 'result' in value) return value.result;
  return value;
}

function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function textValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && 'text' in value) return String(value.text).trim();
  return String(value).trim();
}

export async function readCompletedWorkbook(file, configuration, subject) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const worksheet = workbook.getWorksheet('CO Attainment');
  if (!worksheet) throw new Error('The workbook must include the "CO Attainment" sheet.');

  const storedConfiguration = workbook.getWorksheet('_CO_CONFIG')?.getColumn(1).values.slice(1).join('');
  const saved = JSON.parse(storedConfiguration || 'null');
  // Templates generated before the shared-target change can still be filled and uploaded.
  for (const level of saved?.levels || []) delete level.externalStudents;
  if (JSON.stringify(saved) !== JSON.stringify(configuration)) {
    throw new Error('This workbook does not match the currently generated configuration. Download a fresh template and enter the marks again.');
  }
  if (!textValue(worksheet.getCell('A5').value).startsWith(TEMPLATE_TITLE)) {
    throw new Error('The workbook title is missing or has been changed. Please use the generated template.');
  }

  const studentHeaders = [...STUDENT_HEADERS];
  if (worksheet.getCell(COLUMN_HEADER_ROW, 3).value === 'Batch') studentHeaders.splice(2, 0, 'Batch');
  const headers = workbookHeaders(configuration, studentHeaders);
  const seatIndex = studentHeaders.indexOf('Exam Seat No');
  const nameColumn = studentHeaders.indexOf('Name of the Student') + 1;
  for (let index = 0; index < headers.length; index += 1) {
    if (textValue(worksheet.getCell(COLUMN_HEADER_ROW, index + 1).value) !== headers[index]) {
      throw new Error(`Expected column "${headers[index]}" in column ${index + 1}. Please use the generated template without changing its headers.`);
    }
  }

  let column = studentHeaders.length + 1;
  for (const outcome of configuration.outcomes) {
    if (textValue(worksheet.getCell(GROUP_HEADER_ROW, column).value) !== `CO${outcome.co}`) {
      throw new Error(`The CO${outcome.co} assignment group is missing or has been changed.`);
    }
    column += outcome.assignments.length;
  }
  if (textValue(worksheet.getCell(GROUP_HEADER_ROW, column).value) !== 'UA') {
    throw new Error('The UA component group is missing or has been changed.');
  }
  let maxMarksColumn = studentHeaders.length + 1;
  for (const outcome of configuration.outcomes) {
    for (const assignment of outcome.assignments) {
      if (parseNumber(worksheet.getCell(MAX_MARKS_ROW, maxMarksColumn).value) !== ASSIGNMENT_MAX_MARKS) {
        throw new Error(`The maximum marks for "${assignment.name}" must remain ${ASSIGNMENT_MAX_MARKS}.`);
      }
      maxMarksColumn += 1;
    }
  }
  for (const component of configuration.components) {
    const displayedMaximum = readCellValue(worksheet.getCell(MAX_MARKS_ROW, maxMarksColumn));
    if (component.maxMarks === null) {
      if (textValue(displayedMaximum) !== `SPPU ${component.sppuCode} maximum unavailable`) {
        throw new Error(`The SPPU maximum marks label for ${component.label} has been changed.`);
      }
    } else if (parseNumber(displayedMaximum) !== component.maxMarks) {
      throw new Error(`The SPPU maximum marks for ${component.label} do not match the subject information.`);
    }
    maxMarksColumn += 1;
  }

  const assignments = configuration.outcomes.flatMap(co => co.assignments);
  const bySeat = new Map(subject.students.map(student => [student.seat, student]));
  const records = [];
  const seen = new Set();
  for (let n = STUDENT_START_ROW; n <= worksheet.rowCount; n++) {
    const row = worksheet.getRow(n);
    if (!row.actualCellCount) continue;
    const values = headers.map((_, i) => readCellValue(row.getCell(i + 1)));
    if (values.every(v => !textValue(v))) continue;
    const roll = textValue(values[1]);
    const seat = textValue(values[seatIndex]).toUpperCase();
    if (!roll || !seat) throw Error(`Row ${n}: enter both roll and seat numbers.`);
    if (seen.has(seat)) throw Error(`Row ${n}: duplicate seat ${seat}.`);
    seen.add(seat);
    const student = bySeat.get(seat);
    if (!student) throw Error(`Row ${n}: seat ${seat} was not found for subject ${subject.subjectCode} in this ledger.`);
    const marks = {};
    assignments.forEach((a, i) => {
      const raw = values[studentHeaders.length + i];
      const mark = textValue(raw).toUpperCase() === 'AB' ? 'AB' : parseNumber(raw);
      if (mark !== 'AB' && (mark === null || mark < 0 || mark > a.maxMarks)) throw Error(`Row ${n}: enter 0–${a.maxMarks} or AB for ${a.name}.`);
      marks[a.key] = mark;
    });
    row.getCell(1).value = records.length + 1;
    row.getCell(nameColumn).value = student.name;
    configuration.components.forEach((c, i) => {
      const v = student.marks[c.key];
      if (v !== 'AB' && (!Number.isFinite(v) || v < 0 || v > c.maxMarks)) throw Error(`Row ${n}: ${seat} has missing or invalid ${c.label} marks in the ledger.`);
      row.getCell(studentHeaders.length + assignments.length + i + 1).value = v;
    });
    records.push({ roll, seat, marks });
  }
  if (!records.length) throw Error('Enter at least one student in the template.');
  return { workbook, records };
}
