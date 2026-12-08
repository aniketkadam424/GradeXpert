import React, { useState, useEffect, useRef } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, LineChart, Line, LabelList,
  ComposedChart
} from 'recharts';
import { MeritRanking, SubjectRankings, FailedRanking, LedgerReports } from './LedgerRankings.jsx';
import COAttainment from './COAttainment.jsx';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5001/api';

const navigation = [
  ['dashboard', 'Dashboard', 'M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z'],
  ['upload', 'Upload Ledger', 'M12 15V3m-5 5 5-5 5 5 M4 15v5h16v-5'],
  ['merit', 'Merit List', 'M7 3h10v5a5 5 0 0 1-10 0z M7 5H3v2a4 4 0 0 0 5 4m9-6h4v2a4 4 0 0 1-5 4m-4 2v5m-4 3h8'],
  ['failed', 'Failed Students', 'M12 3 2 20h20z M12 9v5m0 3v.1'],
  ['reports', 'Reports', 'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h6'],
  ['history', 'History Logs', 'M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v5l3 2'],
  ['attainment', 'CO Attainment', 'm2 9 10-5 10 5-10 5z M6 12v5l6 3 6-3v-5'],
];

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [user, setUser] = useState(null);
  
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [institute, setInstitute] = useState('PICT');
  const [department, setDepartment] = useState('Computer Engineering');
  
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isAttainmentDemo, setIsAttainmentDemo] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [activeUploadId, setActiveUploadId] = useState('');
  const [stats, setStats] = useState({
    totalStudents: 0,
    passedStudents: 0,
    failedStudents: 0,
    unknownStudents: 0,
    passPercentage: 0,
    collegeTopper: null
  });
  const [branchAnalysis, setBranchAnalysis] = useState([]);
  const [meritList, setMeritList] = useState([]);
  const [failedStudents, setFailedStudents] = useState([]);
  const [subjectAnalysis, setSubjectAnalysis] = useState([]);
  const [semesterProgress, setSemesterProgress] = useState({ has_progress: false, semesters: [] });
  const [semesterComparison, setSemesterComparison] = useState([]);
  const [semesterDetails, setSemesterDetails] = useState(null);
  const [studentPrn, setStudentPrn] = useState('');
  const [studentProgress, setStudentProgress] = useState(null);
  const [studentProgressError, setStudentProgressError] = useState('');
  const [subjectRankings, setSubjectRankings] = useState([]);
  const [loadedUploadId, setLoadedUploadId] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState('');
  const dashboardRequestId = useRef(0);
  
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [replaceUploadId, setReplaceUploadId] = useState('');
  const [manualSemester, setManualSemester] = useState('');
  const [manualAcademicYear, setManualAcademicYear] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (token) {
      localStorage.setItem('token', token);
      fetchMe();
      fetchHistory();
    } else {
      localStorage.removeItem('token');
      setUser(null);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchDashboardData(activeUploadId);
    }
  }, [token, activeUploadId]);

  const fetchMe = async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data);
      } else {
        handleLogout();
      }
    } catch (e) {
      setErrorMessage('Failed to fetch user context');
    }
  };

  const fetchHistory = async () => {
    try {
      const res = await fetch(`${API_BASE}/history`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUploads(data);
        setActiveUploadId(current => data.some(upload => String(upload.id) === current)
          ? current : String(data[0]?.id ?? ''));
      } else {
        const data = await res.json();
        setErrorMessage(data.error || 'Failed to load upload history.');
      }
    } catch (error) {
      setErrorMessage('Unable to connect to the API while loading upload history.');
    }
  };

  const fetchDashboardData = async (uploadId) => {
    const queryParam = uploadId ? `?upload_id=${uploadId}` : '';
    const requestId = ++dashboardRequestId.current;
    setDashboardLoading(true);
    setDashboardError('');
    const headers = { Authorization: `Bearer ${token}` };
    const paths = [
      `/dashboard/stats${queryParam}`,
      `/analysis/branch${queryParam}`,
      `/analysis/merit${queryParam}`,
      `/analysis/failed${queryParam}`,
      `/analysis/subjects${queryParam}`,
      '/analysis/semester-progress',
      '/analysis/semester-comparison',
      `/ledger/details${queryParam}`,
      `/analysis/subject-rankings${queryParam}`
    ];
    const results = await Promise.allSettled(paths.map(async (endpoint) => {
      const response = await fetch(`${API_BASE}${endpoint}`, { headers });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `${endpoint} returned ${response.status}`);
      return body;
    }));

    if (requestId !== dashboardRequestId.current) return;

    const setters = [
      setStats,
      setBranchAnalysis,
      setMeritList,
      setFailedStudents,
      setSubjectAnalysis,
      setSemesterProgress,
      setSemesterComparison,
      setSemesterDetails,
      setSubjectRankings
    ];
    const errors = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') setters[index](result.value);
      else errors.push(result.reason?.message || 'Dashboard data could not be loaded');
    });
    setLoadedUploadId(uploadId);
    if (errors.length > 0) setDashboardError(errors.join(' · '));
    setDashboardLoading(false);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (res.ok) {
        setToken(data.access_token);
        setSuccessMessage('Logged in successfully!');
      } else {
        setErrorMessage(data.error || 'Invalid credentials');
      }
    } catch (err) {
      setErrorMessage('Network connection error');
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          registration_id: username,
          institute,
          department,
          password
        })
      });
      const data = await res.json();
      if (res.ok) {
        setSuccessMessage('Registration successful! Please login.');
        setIsRegister(false);
      } else {
        setErrorMessage(data.error || 'Registration failed');
      }
    } catch (err) {
      setErrorMessage('Network connection error');
    }
  };

  const handleLogout = () => {
    dashboardRequestId.current++;
    setActiveTab('dashboard');
    setIsAttainmentDemo(false);
    setToken('');
    setUser(null);
    setUploads([]);
    setActiveUploadId('');
    setStats({
      totalStudents: 0,
      passedStudents: 0,
      failedStudents: 0,
      unknownStudents: 0,
      passPercentage: 0,
      collegeTopper: null
    });
    setBranchAnalysis([]);
    setMeritList([]);
    setFailedStudents([]);
    setSubjectRankings([]);
    setLoadedUploadId(null);
    setSubjectAnalysis([]);
    setSemesterProgress({ has_progress: false, semesters: [] });
    setSemesterComparison([]);
    setSemesterDetails(null);
    setStudentProgress(null);
    setDashboardLoading(false);
    setDashboardError('');
  };

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMessage('Please select a file first.');
      return;
    }
    
    setIsUploading(true);
    setSuccessMessage('');
    setErrorMessage('');

    const formData = new FormData();
    formData.append('ledger', selectedFile);
    if (replaceUploadId) formData.append('replace_upload_id', replaceUploadId);
    if (manualSemester) formData.append('semester', manualSemester);
    if (manualAcademicYear) formData.append('academic_year', manualAcademicYear);

    try {
      const res = await fetch(`${API_BASE}/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      const data = await res.json();
      if (res.ok) {
        setSuccessMessage(data.message || 'File uploaded and parsed successfully!');
        setSelectedFile(null);
        const updatedUploadId = String(data.upload_id);
        const isReprocessingActiveUpload = activeUploadId === updatedUploadId;
        setStudentProgress(null);
        setStudentProgressError('');

        setActiveUploadId(updatedUploadId);
        setActiveTab('dashboard');
        setReplaceUploadId('');
        setManualSemester('');
        setManualAcademicYear('');
        await fetchHistory();
        if (isReprocessingActiveUpload) await fetchDashboardData(updatedUploadId);
      } else {
        setErrorMessage(data.requires_semester_selection
          ? `${data.error} Select the semester above and retry the upload.`
          : data.error || 'File processing failed');
      }
    } catch (err) {
      setErrorMessage('Upload request timed out or connection refused');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteHistory = async (id) => {
    if (!confirm('Are you sure you want to delete this ledger upload? All student records associated with it will be cleared.')) return;
    try {
      const res = await fetch(`${API_BASE}/history/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setSuccessMessage('Ledger deleted successfully');
        if (activeUploadId === id) {
          setActiveUploadId('');
        }
        fetchHistory();
      } else {
        const data = await res.json();
        setErrorMessage(data.error || 'Delete failed');
      }
    } catch (e) {
      setErrorMessage('Network error');
    }
  };

  const rankingsReady = loadedUploadId === activeUploadId && !dashboardLoading && !dashboardError;

  if (!token && !isAttainmentDemo) {
    return (
      <div className="auth-shell">
        <div className="bg-decor decoration-blue-1"></div>
        <div className="bg-decor decoration-blue-2"></div>
        <div className="auth-container">
          <div className="auth-header">
            <h1>GradeXpert</h1>
            <p>PICT Result Analysis & SPPU Ledger Parsing Portal</p>
          </div>

          <form onSubmit={isRegister ? handleRegister : handleLogin} className="auth-form">
            <h2>{isRegister ? 'Create Faculty Account' : 'Sign In'}</h2>
            
            {successMessage && <div className="toast toast-success">{successMessage}</div>}
            {errorMessage && <div className="toast toast-error">{errorMessage}</div>}

            {isRegister && (
              <>
                <div className="form-group">
                  <label htmlFor="name">Full Name</label>
                  <input
                    id="name"
                    type="text"
                    required
                    placeholder="Enter your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                
                <div className="form-group">
                  <label htmlFor="institute">Institute Name</label>
                  <input
                    id="institute"
                    type="text"
                    required
                    value={institute}
                    onChange={(e) => setInstitute(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="department">Department</label>
                  <select
                    id="department"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    <option value="Computer Engineering">Computer Engineering</option>
                    <option value="Information Technology">Information Technology</option>
                    <option value="Electronics and Telecommunication">Electronics & Telecom</option>
                    <option value="Artificial Intelligence and Data Science">AI & Data Science</option>
                  </select>
                </div>
              </>
            )}

            <div className="form-group">
              <label htmlFor="username">Registration ID (Username)</label>
              <input
                id="username"
                type="text"
                required
                placeholder="e.g. REG12345"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                required
                placeholder="Enter secure password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary">
              {isRegister ? 'Register Account' : 'Sign In'}
            </button>

            <p className="auth-toggle">
              {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
              <button type="button" onClick={() => { setIsRegister(!isRegister); setErrorMessage(''); setSuccessMessage(''); }}>
                {isRegister ? 'Sign In' : 'Register Now'}
              </button>
            </p>
          </form>
          <button
            type="button"
            className="btn btn-secondary demo-entry"
            onClick={() => {
              setActiveTab('attainment');
              setIsAttainmentDemo(true);
              setSuccessMessage('');
              setErrorMessage('');
            }}
          >
            Open CO Attainment demo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`app-shell ${activeTab === 'attainment' ? 'attainment-shell' : ''}`}>
      <div className="bg-decor decoration-blue-1"></div>
      <div className="bg-decor decoration-blue-2"></div>

      {}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
            <path d="M2 17l10 5 10-5M2 12l10 5 10-5"></path>
          </svg>
          <span>GradeXpert</span>
        </div>

        {token && user && (
          <div className="user-profile">
            <div className="user-avatar">{(user.name || user.username || '?').charAt(0).toUpperCase()}</div>
            <div className="user-info">
              <h3>{user.name || user.username || 'User'}</h3>
              <p className="role-tag">{user.role}</p>
              <p className="branch-text">{user.branch}</p>
            </div>
          </div>
        )}

        <nav className="nav-menu" aria-label="Main navigation">
          {navigation.filter(([id]) => token || id === 'attainment').map(([id, label, icon]) => (
            <button key={id} className={activeTab === id ? 'active' : ''}
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => { setActiveTab(id); if (id === 'history') fetchHistory(); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={icon} />
              </svg>
              {label}
            </button>
          ))}
        </nav>

        <button
          onClick={() => {
            if (token) handleLogout();
            else {
              setIsAttainmentDemo(false);
              setActiveTab('dashboard');
            }
          }}
          className="btn-logout"
        >
          {token ? 'Sign Out' : 'Exit Demo'}
        </button>
      </aside>

      {}
      <main className="workspace">
        <header className="workspace-header">
          <div className="workspace-title">
            <h1>{activeTab === 'attainment' ? 'CO Attainment' : 'Student Performance Dashboard'}</h1>
            <p>{activeTab === 'attainment' ? 'Internal Assessment and Term Work' : 'Pune Institute of Computer Technology (PICT)'}</p>
          </div>
          
          {uploads.length > 0 && (
            <div className="batch-selector">
              <label htmlFor="batch-select">Active Ledger Batch:</label>
              <select
                id="batch-select"
                value={activeUploadId}
                onChange={(e) => setActiveUploadId(e.target.value)}
              >
                {uploads.map(u => (
                  <option key={u.id} value={u.id}>{u.filename} ({u.upload_date})</option>
                ))}
              </select>
            </div>
          )}
        </header>

        {successMessage && <div className="toast toast-success">{successMessage}</div>}
        {errorMessage && <div className="toast toast-error">{errorMessage}</div>}

        {}
        {dashboardError && <div className="toast toast-error" role="alert">{dashboardError}</div>}
        {dashboardLoading && <div className="toast toast-loading" role="status">Loading ledger analytics…</div>}
        {activeTab === 'dashboard' && !dashboardLoading && !dashboardError && (
          <div className="tab-pane">
            <div className="stats-grid">
              <div className="stat-card border-blue">
                <h3>Total Processed</h3>
                <div className="stat-value">{stats.totalStudents}</div>
                <p>Students in active ledger</p>
              </div>
              <div className="stat-card border-green">
                <h3>Passed Students</h3>
                <div className="stat-value text-green">{stats.passedStudents}</div>
                <p>Successfully passed all terms</p>
              </div>
              <div className="stat-card border-red">
                <h3>Failed Students</h3>
                <div className="stat-value text-red">{stats.failedStudents}</div>
                <p>Students with active backlog (F)</p>
              </div>
              <div className="stat-card border-indigo">
                <h3>Pass Percentage</h3>
                <div className="stat-value text-indigo">{stats.passPercentage}%</div>
                <p>PICT Academic performance index</p>
              </div>
            </div>

            {semesterDetails && (
              <div className="semester-info panel">
                <h2>Semester Information</h2>
                <p><strong>{semesterDetails.semester ? `Semester ${semesterDetails.semester}` : 'Semester not detected'}</strong></p>
                <p>Academic Year: {semesterDetails.academic_year || 'Not detected'}</p>
              </div>
            )}

            <div className="panel">
              <h2>Subject-wise Performance Analysis</h2>
              {subjectAnalysis.length > 0 && subjectAnalysis.every(subject =>
                subject.passed_students === 0 &&
                subject.failed_students === 0 &&
                subject.unknown_students === subject.total_students
              ) && (
                <p className="toast toast-info">
                  These stored results predate subject-status tracking. Their pass/fail counts cannot be recovered safely; upload the original ledger again to parse current subject results.
                </p>
              )}
              {subjectAnalysis.length > 0 ? (
                <div className="chart-container">
                  <div className="grade-legend"><span>Passed students</span><span>Failed students</span></div>
                  <div className="subject-chart-scroll"><div style={{ minWidth: Math.max(480, subjectAnalysis.length * 85) }}>
                  <ResponsiveContainer width="100%" height={420}>
                    <BarChart data={subjectAnalysis} margin={{ top: 20, right: 20, bottom: 8, left: 0 }}>
                      <defs>
                        <linearGradient id="subject-pass-fill" x2="0" y2="1">
                          <stop stopColor="var(--bar-pass-light)" />
                          <stop offset="100%" stopColor="var(--bar-pass-base)" />
                        </linearGradient>
                        <linearGradient id="subject-fail-fill" x2="0" y2="1">
                          <stop stopColor="var(--error)" />
                          <stop offset="100%" stopColor="var(--bar-fail-base)" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.18)" />
                      <XAxis dataKey="subject_name" angle={-42} textAnchor="end" interval={0} height={145} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)' }} />
                      <Tooltip content={({ active, payload }) => {
                        const subject = payload?.[0]?.payload;
                        if (!active || !subject) return null;
                        return (
                          <div className="chart-tooltip">
                            <strong>{subject.subject_name} {subject.subject_code ? `(${subject.subject_code})` : ''}</strong>
                            <span>Total appearing: {subject.total_students}</span>
                            <span>Passed: {subject.passed_students}</span>
                            <span>Failed: {subject.failed_students}</span>
                            <span>Pass percentage: {subject.pass_percentage}%</span>
                          </div>
                        );
                      }} />
                      <Bar name="Passed students" dataKey="passed_students" fill="url(#subject-pass-fill)" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="passed_students" position="top" fill="var(--text-main)" />
                      </Bar>
                      <Bar name="Failed students" dataKey="failed_students" fill="url(#subject-fail-fill)" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="failed_students" position="top" fill="var(--text-main)" />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  </div></div>
                </div>
              ) : (
                <p className="empty-state">No subject-wise records are available for this ledger.</p>
              )}
            </div>

            <div className="panel">
              <h2>Semester-wise Academic Progress</h2>
              {semesterProgress.has_progress ? (
                <>
                  <div className="chart-grid">
                    <div className="chart-container">
                      <h3>Overall Pass Percentage</h3>
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={semesterProgress.semesters}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.18)" />
                          <XAxis dataKey="semester" tick={{ fill: 'var(--text-muted)' }} />
                          <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-muted)' }} />
                          <Tooltip />
                          <Legend />
                          <Line type="monotone" dataKey="pass_percentage" name="Pass percentage" stroke="var(--primary)" strokeWidth={3} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="chart-container">
                      <h3>Average SGPA</h3>
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={semesterProgress.semesters}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.18)" />
                          <XAxis dataKey="semester" tick={{ fill: 'var(--text-muted)' }} />
                          <YAxis domain={[0, 10]} tick={{ fill: 'var(--text-muted)' }} />
                          <Tooltip />
                          <Legend />
                          <Line type="monotone" dataKey="average_sgpa" name="Average SGPA" stroke="var(--indigo)" strokeWidth={3} connectNulls />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  {semesterComparison.length > 1 && (
                    <div className="semester-comparison">
                      <h3>Semester Comparison</h3>
                      <ResponsiveContainer width="100%" height={340}>
                        <ComposedChart data={semesterComparison} margin={{ top: 20, right: 55, bottom: 10, left: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.18)" />
                          <XAxis dataKey="semester" tick={{ fill: 'var(--text-muted)' }} />
                          <YAxis yAxisId="count" allowDecimals={false} tick={{ fill: 'var(--text-muted)' }} />
                          <YAxis yAxisId="percent" orientation="right" domain={[0, 100]} tick={{ fill: 'var(--text-muted)' }} />
                          <YAxis yAxisId="sgpa" orientation="right" domain={[0, 10]} tick={{ fill: 'var(--text-muted)' }} />
                          <Tooltip />
                          <Legend />
                          <Bar yAxisId="count" dataKey="total_students" name="Total students" fill="var(--primary)" />
                          <Bar yAxisId="count" dataKey="passed_students" name="Passed" fill="var(--bar-pass-base)" />
                          <Bar yAxisId="count" dataKey="failed_students" name="Failed" fill="var(--error)" />
                          <Line yAxisId="percent" type="monotone" dataKey="pass_percentage" name="Pass percentage" stroke="var(--primary)" strokeWidth={2} />
                          <Line yAxisId="sgpa" type="monotone" dataKey="average_sgpa" name="Average SGPA" stroke="var(--indigo)" strokeWidth={2} connectNulls />
                        </ComposedChart>
                      </ResponsiveContainer>
                      <div className="table-responsive">
                        <table>
                          <thead>
                            <tr>
                              <th>Semester</th>
                              <th>Total</th>
                              <th>Passed</th>
                              <th>Failed</th>
                              <th>Pass %</th>
                              <th>Average SGPA</th>
                            </tr>
                          </thead>
                          <tbody>
                            {semesterComparison.map(row => (
                              <tr key={row.ledger_id}>
                                <td>{row.semester}{row.academic_year ? ` (${row.academic_year})` : ''}</td>
                                <td>{row.total_students}</td>
                                <td>{row.passed_students}</td>
                                <td>{row.failed_students}</td>
                                <td>{row.pass_percentage}%</td>
                                <td>{row.average_sgpa ?? 'N/A'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  <div className="student-progress-search">
                    <input
                      type="text"
                      placeholder="Search student progress by PRN"
                      value={studentPrn}
                      onChange={(e) => setStudentPrn(e.target.value)}
                    />
                    <button
                      className="btn btn-secondary"
                      onClick={async () => {
                        if (!studentPrn.trim()) return;
                        try {
                          const res = await fetch(`${API_BASE}/students/${encodeURIComponent(studentPrn.trim())}/progress`, {
                            headers: { Authorization: `Bearer ${token}` }
                          });
                          const data = await res.json();
                          if (res.ok) {
                            setStudentProgress(data);
                            setStudentProgressError('');
                          } else {
                            setStudentProgress(null);
                            setStudentProgressError(data.error || 'Student progress could not be loaded.');
                          }
                        } catch (error) {
                          setStudentProgress(null);
                          setStudentProgressError('Unable to connect to the API while loading student progress.');
                        }
                      }}
                    >
                      View Student Progress
                    </button>
                  </div>
                  {studentProgressError && <p className="toast toast-error">{studentProgressError}</p>}
                  {studentProgress && (
                    <div className="student-progress-chart">
                      {studentProgress.records.length > 1 && studentProgress.records.some(record => record.sgpa !== null) ? (
                        <ResponsiveContainer width="100%" height={300}>
                          <LineChart data={studentProgress.records}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,.18)" />
                            <XAxis dataKey="semester" tick={{ fill: 'var(--text-muted)' }} />
                            <YAxis domain={[0, 10]} tick={{ fill: 'var(--text-muted)' }} />
                            <Tooltip />
                            <Legend />
                            <Line type="monotone" dataKey="sgpa" name="Student SGPA" stroke="var(--success)" strokeWidth={3} connectNulls />
                          </LineChart>
                        </ResponsiveContainer>
                      ) : (
                        <p className="empty-state">
                          {studentProgress.records.length === 0
                            ? 'No records found for this PRN.'
                            : 'Not enough valid SGPA records to draw a progress graph.'}
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="empty-state">{semesterProgress.message || 'Upload additional semester ledgers to view academic progress.'}</p>
              )}
            </div>

            <div className="panel">
              <h2>Department Performance Overview</h2>
              <div className="table-responsive">
                <table>
                  <thead>
                    <tr>
                      <th>Department Name</th>
                      <th>Pass Percentage</th>
                      <th>Approx. Avg Marks (SGPA x 10)</th>
                      <th>Department Topper</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branchAnalysis.length > 0 ? (
                      branchAnalysis.map((b, idx) => (
                        <tr key={idx}>
                          <td><strong>{b.name}</strong></td>
                          <td>
                            <div className="progress-bar-container">
                              <div className="progress-bar-fill" style={{ width: `${b.passPercentage}%` }}></div>
                              <span>{b.passPercentage}%</span>
                            </div>
                          </td>
                          <td>{b.avgMarks} / 100</td>
                          <td>🏆 {b.topper}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="4" className="text-center">No branch analysis metrics available. Upload a ledger PDF first.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {}
        {activeTab === 'upload' && (
          <div className="tab-pane">
            <div className="panel upload-panel">
              <h2>Upload SPPU Ledger (PDF Format)</h2>
              <p>Upload Pune University student result ledger PDFs here. The backend Python parser will extract student seat numbers, names, subject components (Insem, ESE, Oral, TW), SGPA scores, and fail indicators dynamically.</p>

              <form onSubmit={handleFileUpload} className="upload-form">
                <div className="file-dropzone">
                  <input
                    type="file"
                    accept=".pdf"
                    id="ledger-file"
                    onChange={(e) => setSelectedFile(e.target.files[0])}
                  />
                  <label htmlFor="ledger-file">
                    <span className="upload-symbol" aria-hidden="true">
                      <svg width="38" height="38" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 24H7a5 5 0 0 1-.7-9.95A9 9 0 0 1 23.8 12a6.1 6.1 0 0 1 1.1 12H23" />
                        <path d={selectedFile ? 'm11 21 3.4 3.4L21 17' : 'M16 27V15m-5 5 5-5 5 5'} />
                      </svg>
                    </span>
                    {selectedFile ? (
                      <div className="file-info">
                        <p>{selectedFile.name}</p>
                        <p className="file-size">{(selectedFile.size / (1024 * 1024)).toFixed(2)} MB</p>
                      </div>
                    ) : <p>Drop your ledger PDF here or click to browse</p>}
                  </label>
                </div>

                <div className="ledger-verification-grid">
                  <div className="form-group">
                    <label htmlFor="replace-ledger">Existing ledger (optional)</label>
                    <select
                      id="replace-ledger"
                      value={replaceUploadId}
                      onChange={(e) => setReplaceUploadId(e.target.value)}
                    >
                      <option value="">Save a new analysis in history</option>
                      {uploads.map(upload => (
                        <option key={upload.id} value={upload.id}>
                          #{upload.id} {upload.filename} ({upload.upload_date})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="manual-semester">Semester (verify or set manually)</label>
                    <select id="manual-semester" value={manualSemester} onChange={(e) => setManualSemester(e.target.value)}>
                      <option value="">Use detected semester</option>
                      {[1,2,3,4,5,6,7,8].map(n => <option key={n} value={n}>Semester {n}</option>)}
                    </select>
                  </div>
                  {replaceUploadId && (
                    <p className="text-muted">
                      Reprocessing replaces the selected ledger's saved student and mark records while preserving its upload history entry.
                    </p>
                  )}
                  <div className="form-group">
                    <label htmlFor="manual-year">Academic year (optional)</label>
                    <input
                      id="manual-year"
                      type="text"
                      placeholder="e.g. 2025-2026"
                      value={manualAcademicYear}
                      onChange={(e) => setManualAcademicYear(e.target.value)}
                    />
                  </div>
                </div>

                <button type="submit" disabled={isUploading || !selectedFile} className="btn btn-primary btn-large">
                  {isUploading ? 'Parsing PDF Ledger & Saving Database...' : 'Upload & Parse Results'}
                </button>
              </form>

              {isUploading && (
                <div className="parsing-loader">
                  <div className="spinner"></div>
                  <p>Executing PyMuPDF and Pandas parser. This extracts thousands of subject marks arrays. Please wait...</p>
                </div>
              )}
            </div>
          </div>
        )}

        {}
        {activeTab === 'merit' && rankingsReady && (
          <div className="tab-pane">
            <SubjectRankings key={activeUploadId} subjects={subjectRankings} />
            <MeritRanking key={activeUploadId + "-merit"} students={meritList} />
          </div>
        )}

        {}
        {activeTab === 'failed' && rankingsReady && (
          <div className="tab-pane">
            <FailedRanking key={activeUploadId} students={failedStudents} />
            <SubjectRankings key={`failed-${activeUploadId}`} subjects={subjectRankings} failuresOnly />
          </div>
        )}
        {activeTab === 'reports' && rankingsReady && (
          <LedgerReports key={activeUploadId} ledger={uploads.find(u => String(u.id) === activeUploadId)}
            subjects={subjectRankings} merit={meritList} failed={failedStudents} apiBase={API_BASE} />
        )}
        {activeTab === 'history' && (
          <div className="tab-pane">
            <div className="panel">
              <h2>Ledger Analysis History</h2>
              <div className="table-responsive">
                <table>
                  <thead>
                    <tr>
                      <th>Uploaded Ledger Filename</th>
                      <th>Upload Date</th>
                      <th>Semester</th>
                      <th>Academic Year</th>
                      <th>Total Students</th>
                      <th>Pass Percentage</th>
                      <th>Pass / Fail Ratio</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {uploads.length > 0 ? (
                      uploads.map(u => (
                        <tr key={u.id}>
                          <td><strong>{u.filename}</strong></td>
                          <td>{u.upload_date}</td>
                          <td>{u.semester ? `Semester ${u.semester}` : 'Needs verification'}</td>
                          <td>{u.academic_year || 'Not detected'}</td>
                          <td>{u.total_students}</td>
                          <td>{u.pass_percentage}%</td>
                          <td>
                            <span className="text-green">{u.pass_count} Passed</span> /{' '}
                            <span className="text-red">{u.fail_count} Failed</span>
                          </td>
                          <td>
                            <div className="action-buttons">
                              <button
                                className="btn btn-secondary btn-small"
                                onClick={() => { setActiveUploadId(String(u.id)); setActiveTab('dashboard'); }}
                              >
                                View analysis
                              </button>
                              <a
                                href={`${API_BASE}/download/report/${u.id}`}
                                className="btn btn-secondary btn-small"
                                target="_blank"
                                rel="noreferrer"
                              >
                                📥 Download Excel
                              </a>
                              <button
                                onClick={() => handleDeleteHistory(u.id)}
                                className="btn btn-danger btn-small"
                              >
                                🗑️ Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="8" className="text-center">No ledger analyses are visible to this account. Upload a ledger to save its results here.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
        {activeTab === 'attainment' && (
          <COAttainment
            key={activeUploadId}
            ledgerId={activeUploadId} token={token} apiBase={API_BASE} subjects={subjectRankings}
            institutionName={user?.institute || ''}
            departmentName={user?.branch || ''}
          />
        )}
      </main>
    </div>
  );
}
