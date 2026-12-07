import React, { Fragment, useState } from 'react';
import { exportRankings, reportNames, subjectLabel } from './ledgerReports.js';

const initialRows = 20;

function ListToggle({ count, open, onToggle, tableId }) {
  if (count <= initialRows) return null;
  return <button type="button" className="btn btn-secondary ranking-toggle" aria-controls={tableId}
    aria-expanded={open} onClick={onToggle}>{open ? 'Show less' : `Show more (${count - initialRows})`}</button>;
}

function matchingStudents(students, query) {
  const term = query.trim().toLowerCase();
  return students.map((student, i) => ({ ...student, rank: i + 1 }))
    .filter(s => s.name.toLowerCase().includes(term) || s.seat_no.toLowerCase().includes(term));
}

export function MeritRanking({ students }) {
  const [query, search] = useState('');
  const [open, setOpen] = useState(false);
  const rows = matchingStudents(students, query);
  return <section className="panel">
    <div className="panel-header"><h2>Merit List (Academic Rankings)</h2>
      <input className="search-input" aria-label="Search merit list" placeholder="Search name or seat number"
        value={query} onChange={e => { search(e.target.value); setOpen(false); }} />
    </div>
    <div className="table-responsive"><table id="overall-merit"><thead><tr>
      <th>Rank</th><th>Seat No</th><th>Student Name</th><th>Department</th><th>SGPA</th><th>Status</th>
    </tr></thead><tbody>
      {(open ? rows : rows.slice(0, initialRows)).map(s => <tr key={s.seat_no}>
        <td><strong>#{s.rank}</strong></td><td>{s.seat_no}</td><td><strong>{s.name}</strong></td><td>{s.branch}</td>
        <td><span className="badge-sgpa">{s.sgpa ?? '—'}</span></td>
        <td><span className={`badge-status ${s.status === 'Pass' ? 'badge-pass' : s.status === 'Fail' ? 'badge-fail' : ''}`}>{s.status}</span></td>
      </tr>)}
      {!rows.length && <tr><td colSpan={6}>No matching merit records.</td></tr>}
    </tbody></table></div>
    <ListToggle count={rows.length} open={open} tableId="overall-merit" onToggle={() => setOpen(!open)} />
  </section>;
}

export function SubjectRankings({ subjects, failuresOnly = false }) {
  const [selectedId, select] = useState(null);
  const subject = subjects.find(s => s.id === selectedId);
  const students = subject?.students || [];
  const rows = failuresOnly ? students.filter(s => s.grade === 'F') : students;
  return <section className="panel">
    <h2>{failuresOnly ? 'Subject-wise failed students' : 'Subject-wise merit lists'}</h2>
    <div className="subject-picker">
      {subjects.map(s => <button type="button" key={s.id} aria-pressed={s.id === selectedId}
        className="btn btn-secondary btn-small" onClick={() => select(s.id)}>
        <strong>{s.name}</strong>
        <small>{[s.code, subjects.some(other => other.id !== s.id && other.code === s.code && other.name === s.name) && s.branch].filter(Boolean).join(' · ')}</small>
      </button>)}
    </div>
    {!subject && <p className="empty-state">{subjects.length ? 'Select a subject to view its students.' : 'No subject records are available.'}</p>}
    {subject && <>
      <h3>{subjectLabel(subject)}</h3>
      {rows.length ? <div className="table-responsive"><table>
        <thead><tr>{!failuresOnly && <th>Rank</th>}<th>Seat number</th><th>Student</th><th>Marks</th><th>Grade</th></tr></thead>
        <tbody>{rows.map(s => <tr key={s.seat_no}>
          {!failuresOnly && <td>{s.rank ?? '—'}</td>}<td>{s.seat_no}</td><td>{s.name}</td>
          <td>{s.marks == null ? '—' : `${s.marks} / ${s.maximum}`}</td><td>{s.grade || '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-state">No students received grade F in this subject.</p>}
    </>}
  </section>;
}

export function FailedRanking({ students }) {
  const [expanded, expand] = useState(null);
  const [query, search] = useState('');
  const [open, setOpen] = useState(false);
  const rows = matchingStudents(students, query);
  return <section className="panel">
    <div className="panel-header"><h2>Students ranked by failed subjects</h2>
      <input className="search-input" aria-label="Search failed students" placeholder="Search name or seat number" value={query} onChange={e => { search(e.target.value); setOpen(false); }} />
    </div>
    <div className="table-responsive"><table id="overall-failed"><thead><tr>
      <th>Rank</th><th>Student</th><th>Seat number</th><th>Subjects failed</th>
    </tr></thead><tbody>
      {(open ? rows : rows.slice(0, initialRows)).map(s => <Fragment key={s.seat_no}>
        <tr><td>{s.rank}</td><td><button className="student-link" aria-expanded={expanded === s.seat_no}
          onClick={() => expand(expanded === s.seat_no ? null : s.seat_no)}>{s.name}</button></td>
          <td>{s.seat_no}</td><td>{s.subjects.length}</td></tr>
        {expanded === s.seat_no && <tr><td colSpan={4}><strong>Subjects with grade F</strong>
          <ul>{s.subjects.map((sub, i) => <li key={i}>{subjectLabel(sub)}</li>)}</ul>
        </td></tr>}
      </Fragment>)}
      {!rows.length && <tr><td colSpan={4}>{query.trim() ? 'No matching students.' : 'No recorded F grades in this ledger.'}</td></tr>}
    </tbody></table></div>
    <ListToggle count={rows.length} open={open} tableId="overall-failed" onToggle={() => setOpen(!open)} />
  </section>;
}

export function LedgerReports({ ledger, subjects, merit, failed, apiBase }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  async function download(type) {
    setBusy(type);
    setError('');
    try {
      let blob;
      if (type === 4) {
        const response = await fetch(`${apiBase}/download/report/${ledger.id}`);
        if (!response.ok) throw new Error('The parsed workbook is unavailable for this upload. Reprocess the original PDF to regenerate it.');
        blob = await response.blob();
      } else {
        const buffer = await exportRankings(type, ledger, merit, failed, subjects);
        blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${ledger.filename.replace(/\.pdf$/i, '')}-${ledger.id}-${reportNames[type]}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      setError(e.message || 'The report could not be downloaded.');
    } finally {
      setBusy(null);
    }
  }
  return <section className="panel"><h2>Reports</h2>
    {ledger ? <>
      <p>{ledger.filename}</p>
      {reportNames.map((name, i) => <div className="ledger-report" key={name}>
        <strong>{name}</strong><button className="btn btn-secondary btn-small" disabled={busy !== null}
          aria-label={`Download ${name} as Excel`} onClick={() => download(i)}>{busy === i ? 'Preparing…' : 'Download Excel'}</button>
      </div>)}
      {error && <p className="toast toast-error" role="alert">{error}</p>}
    </> : <p className="empty-state">Upload a ledger to generate its reports.</p>}
  </section>;
}
