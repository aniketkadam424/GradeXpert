import React, { useEffect, useMemo, useRef, useState } from 'react';
import './COAttainment.css';
import { makeConfiguration, createWorkbook, readCompletedWorkbook, ASSIGNMENT_MAX_MARKS } from './coWorkbook.js';

const LEVEL_MULTIPLIERS = [1, 2, 3];
const UA_COMPONENTS = [
  { key: 'insem', label: 'In-semester exam' },
  { key: 'endsem', label: 'End-semester exam' },
  { key: 'oral', label: 'Oral', shortLabel: 'Oral' },
  { key: 'practical', label: 'Practical', shortLabel: 'Practical' },
  { key: 'termWork', label: 'Term Work', shortLabel: 'TW' }
];
const INITIAL_LEVELS = [
  { targetedMarks: 40, targetedStudents: 90 },
  { targetedMarks: 60, targetedStudents: 70 },
  { targetedMarks: 80, targetedStudents: 50 }
];

function StepHeading({ number, title, detail }) {
  return (
    <div className="att-step-heading">
      <span className="att-step-number">{String(number).padStart(2, '0')}</span>
      <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
    </div>
  );
}

function decimal(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '—';
}

export default function COAttainment({ ledgerId, token, apiBase, subjects = [], institutionName = '', departmentName = '' }) {
  const [coCount, setCoCount] = useState(3);
  const nextAssignmentId = useRef(9);
  const [assignmentsByCo, setAssignmentsByCo] = useState(() => [
    [{ id: 'assignment-1', name: 'A-1' }, { id: 'assignment-2', name: 'A-2' }, { id: 'assignment-3', name: 'A-3' }],
    [{ id: 'assignment-4', name: 'A-4' }, { id: 'assignment-5', name: 'A-5' }, { id: 'assignment-6', name: 'A-6' }],
    [{ id: 'assignment-7', name: 'A-7' }, { id: 'assignment-8', name: 'A-8' }]
  ]);
  const [subjectCode, setSubjectCode] = useState('');
  const [levels, setLevels] = useState(INITIAL_LEVELS);
  const [weights, setWeights] = useState({ ia: 30, ua: 70 });
  const [generatedConfiguration, setGeneratedConfiguration] = useState(null);
  const [generatedWorkbookBlob, setGeneratedWorkbookBlob] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [results, setResults] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);

  const [subjectMetadata, setSubjectMetadata] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [matched, setMatched] = useState(null);
  const [survey, setSurvey] = useState({ value: '', direct: '', indirect: '' });
  const endpoint = `${apiBase}/ledgers/${ledgerId}/subjects/${encodeURIComponent(subjectCode.trim())}/attainment`;
  useEffect(() => {
    setLookupError('');
    setGeneratedConfiguration(null);
    setSelectedFile(null);
    setSubjectMetadata(null);
    setMatched(null);
    setResults(null);
    if (!token || !ledgerId || !subjectCode.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        if (!controller.signal.aborted) setSubjectMetadata(data);
      } catch (e) { if (!controller.signal.aborted) setLookupError(e.message); }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [endpoint, token, ledgerId]);
  const matchingSubjectMetadata = subjectMetadata?.subjectCode === subjectCode.trim() ? subjectMetadata : null;
  const format = useMemo(() => {
    const known = UA_COMPONENTS.filter(component => matchingSubjectMetadata?.components?.[component.key]);
    const components = known;
    return {
      components,
      id: components.map(c => c.key === 'termWork' ? 'term-work' : c.key).join('-'),
      title: components.map(c => c.label).join(' + ')
    };
  }, [matchingSubjectMetadata]);
  const safeCoCount = Number.isInteger(Number(coCount)) && Number(coCount) > 0
    ? Math.min(20, Number(coCount))
    : 0;
  const coNumbers = useMemo(() => Array.from({ length: safeCoCount }, (_, index) => index + 1), [safeCoCount]);
  const includeIndirect = survey.indirect !== '' && Number(survey.indirect) !== 0;
  const configuration = useMemo(
    () => makeConfiguration(
      format,
      assignmentsByCo.slice(0, safeCoCount),
      subjectCode.trim(),
      matchingSubjectMetadata,
      levels,
      weights,
      { institutionName, departmentName, ledgerId, survey: includeIndirect ? { value: Number(survey.value), direct: Number(survey.direct), indirect: Number(survey.indirect) } : null }
    ),
    [format, safeCoCount, assignmentsByCo, subjectCode, matchingSubjectMetadata, levels, weights, institutionName, departmentName, ledgerId, survey, includeIndirect]
  );
  const weightTotal = Math.round((Number(weights.ia) + Number(weights.ua)) * 100) / 100;
  const weightageValid = Number.isFinite(weightTotal) && Math.abs(weightTotal - 100) <= 0.001;
  const configurationIssues = useMemo(() => {
    const issues = [];
    if (!Number.isInteger(Number(coCount)) || Number(coCount) < 1 || Number(coCount) > 20) {
      issues.push('Configure between 1 and 20 course outcomes.');
    }
    if (!matchingSubjectMetadata) issues.push('Select an available subject from an uploaded ledger.');
    if (includeIndirect && (survey.value === '' || Number(survey.value) < 0 || Number(survey.value) > 1 ||
        survey.direct === '' || survey.indirect === '' || Number(survey.direct) < 0 || Number(survey.indirect) < 0 ||
        Number(survey.direct) + Number(survey.indirect) !== 100)) issues.push('Enter a survey score from 0 to 1 and weights totaling 100%.');
    assignmentsByCo.slice(0, safeCoCount).forEach((assignments, index) => {
      const co = index + 1;
      if (assignments.length < 1) issues.push(`CO${co} must have at least one assignment.`);
      const namedAssignments = assignments.map((assignment) => assignment.name.trim());
      if (namedAssignments.some((name) => !name)) issues.push(`CO${co} assignment names cannot be empty.`);
      if (new Set(namedAssignments.map((name) => name.toLocaleLowerCase())).size !== namedAssignments.length) {
        issues.push(`CO${co} assignment names must be unique.`);
      }
    });
    format.components.forEach((component) => {
      const maxMarks = matchingSubjectMetadata?.components?.[component.key]?.maxMarks;
      if (maxMarks !== undefined && (!Number.isFinite(Number(maxMarks)) || Number(maxMarks) <= 0)) {
        issues.push(`${component.label} maximum marks returned for subject ${subjectCode} are invalid.`);
      }
    });
    levels.forEach((level, index) => {
      const marks = Number(level.targetedMarks);
      const students = Number(level.targetedStudents);
      if (level.targetedMarks === '' || !Number.isFinite(marks) || marks < 0 || marks > 100) issues.push(`Level ${index + 1} targeted marks must be between 0% and 100%.`);
      if (!Number.isFinite(students) || students <= 0 || students > 100) issues.push(`Level ${index + 1} targeted students must be greater than 0% and no more than 100%.`);
    });
    const iaWeight = Number(weights.ia);
    const uaWeight = Number(weights.ua);
    if (weights.ia === '' || weights.ua === '' || !Number.isFinite(iaWeight) || iaWeight < 0 || iaWeight > 100 || !Number.isFinite(uaWeight) || uaWeight < 0 || uaWeight > 100 || !weightageValid) {
      issues.push('IA Weight and UA Weight must add up to exactly 100%.');
    }
    return issues;
  }, [format, coCount, assignmentsByCo, safeCoCount, matchingSubjectMetadata, subjectCode, levels, weights, weightageValid, survey, includeIndirect]);
  const configurationIsCurrent = Boolean(
    !configurationIssues.length && configuration && generatedConfiguration && JSON.stringify(configuration) === JSON.stringify(generatedConfiguration)
  );
  const visibleResults = configurationIsCurrent ? results : null;

  const createAssignment = () => {
    const id = `assignment-${nextAssignmentId.current}`;
    nextAssignmentId.current += 1;
    return { id, name: `A-${id.slice('assignment-'.length)}` };
  };
  const updateCoCount = (value) => {
    const nextCount = value === '' ? '' : Number(value);
    setCoCount(nextCount);
    if (Number.isInteger(nextCount) && nextCount > 0 && nextCount <= 20) {
      setAssignmentsByCo(Array.from({ length: nextCount }, (_, index) => assignmentsByCo[index] ?? [createAssignment()]));
    }
  };
  const resizeAssignments = (coIndex, count) => {
    const nextCount = Math.max(0, Math.min(30, Number(count) || 0));
    const currentAssignments = assignmentsByCo[coIndex] || [];
    const nextAssignments = nextCount <= currentAssignments.length
      ? currentAssignments.slice(0, nextCount)
      : [...currentAssignments, ...Array.from({ length: nextCount - currentAssignments.length }, createAssignment)];
    setAssignmentsByCo((current) => current.map((assignments, index) => index === coIndex ? nextAssignments : assignments));
  };
  const updateAssignmentName = (coIndex, assignmentId, name) => {
    setAssignmentsByCo((current) => current.map((assignments, index) => (
      index === coIndex
        ? assignments.map((assignment) => assignment.id === assignmentId ? { ...assignment, name } : assignment)
        : assignments
    )));
  };
  const addAssignment = (coIndex) => {
    const assignment = createAssignment();
    setAssignmentsByCo((current) => current.map((assignments, index) => (
      index === coIndex && assignments.length < 30 ? [...assignments, assignment] : assignments
    )));
  };
  const removeAssignment = (coIndex, assignmentId) => {
    setAssignmentsByCo((current) => current.map((assignments, index) => (
      index === coIndex && assignments.length > 1
        ? assignments.filter((assignment) => assignment.id !== assignmentId)
        : assignments
    )));
  };
  const updateLevel = (index, property, value) => {
    setLevels((current) => current.map((level, levelIndex) => (
      levelIndex === index ? { ...level, [property]: value === '' ? '' : Number(value) } : level
    )));
  };
  const updateWeight = (property, value) => {
    setWeights((current) => ({ ...current, [property]: value === '' ? '' : Number(value) }));
  };

  const generateExcel = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    setResults(null);
    if (configurationIssues.length) {
      setErrorMessage(configurationIssues.join('\n'));
      return;
    }
    setIsGenerating(true);
    try {
      const workbook = await createWorkbook(configuration);
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      setGeneratedConfiguration(configuration);
      setGeneratedWorkbookBlob(blob);
      setSelectedFile(null);
      setMatched(null);
      setSuccessMessage('Excel template generated. Download it, enter roll numbers, seat numbers and assignment marks, then upload the completed file.');
    } catch (error) {
      setErrorMessage(`Could not generate the Excel workbook: ${error.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadExcel = (enriched = false) => {
    if (!configurationIsCurrent || !generatedWorkbookBlob) return;
    const url = URL.createObjectURL(enriched ? matched.blob : generatedWorkbookBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CO_${configuration.subjectCode}_${enriched ? 'Matched' : 'Template'}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const calculateUploadedAttainment = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    if (!configurationIsCurrent || !generatedConfiguration) {
      setErrorMessage('Generate a new Excel template for the current configuration before uploading.');
      return;
    }
    if (!selectedFile) {
      setErrorMessage('Choose the completed Excel file first.');
      return;
    }
    setIsCalculating(true);
    try {
      if (!matched) {
        const { workbook, records } = await readCompletedWorkbook(selectedFile, generatedConfiguration, matchingSubjectMetadata);
        const blob = new Blob([await workbook.xlsx.writeBuffer()]);
        setMatched({ blob, records });
        setSuccessMessage(`Matched ${records.length} seats. Review the enriched workbook before calculating.`);
      } else {
        const response = await fetch(endpoint, { method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ configuration, records: matched.records }) });
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        setResults(result);
        setSuccessMessage(`Calculated attainment for ${matched.records.length} students.`);
      }
    } catch (error) {
      setResults(null);
      setErrorMessage(error.message || 'Could not read the uploaded workbook.');
    } finally {
      setIsCalculating(false);
    }
  };

  return (
    <div className="tab-pane attainment-page">
      <div className="att-page-intro">
        <div>
          <div className="att-eyebrow">COURSE OUTCOME ANALYSIS</div>
          <h2>CO Attainment</h2>
          <p>Configure your assessment, prepare the Excel ledger, and calculate attainment from completed student marks.</p>
        </div>
      </div>

      <div className="att-workflow" aria-label="CO Attainment workflow">
        {['Subject', 'COs & Assignments', 'Level Targets', 'IA / UA weights', 'Overall weights', 'Generate Excel', 'Match & Calculate', 'Results'].map((step, index) => (
          <div className="att-workflow-step" key={step}>
            <span>{index + 1}</span><strong>{step}</strong>
          </div>
        ))}
      </div>

      <section className="att-panel">
        <StepHeading number={1} title="Subject Information" detail="Enter the subject code for the SPPU ledger information included in the generated workbook." />
        <div className="att-subject-info-grid">
          <label className="att-field">
            <span>Subject Code</span>
            <input aria-label="Subject Code" type="text" value={subjectCode} maxLength="20" list="co-subjects" placeholder="Enter or select a code" onChange={(event) => setSubjectCode(event.target.value)} />
            <datalist id="co-subjects">{subjects.map(s => <option key={s.id} value={s.code}>{s.name}</option>)}</datalist>
          </label>
          <div className={`att-subject-lookup ${matchingSubjectMetadata ? 'is-available' : ''}`} role="status">
            {matchingSubjectMetadata
              ? `Subject information found: ${matchingSubjectMetadata.subjectName || subjectCode}${format ? ` · ${format.components.map((component) => `${component.label}: ${matchingSubjectMetadata.components?.[component.key]?.maxMarks ?? 'SPPU maximum unavailable'}`).join(' · ')}` : ''}`
              : lookupError || (!ledgerId ? 'Sign in and select an uploaded ledger to look up a subject.' : 'Select a subject to load its external assessment columns.')}
          </div>
        </div>
      </section>

      <section className="att-panel">
        <StepHeading number={2} title="CO Configuration & Assignments" detail="Set the number of course outcomes and how many assignments map to each one. Assignment maximum marks are fixed at 10." />
        <label className="att-field att-co-count-field">
          <span>Number of COs</span>
          <input aria-label="Number of COs" type="number" min="1" max="20" step="1" value={coCount} onChange={(event) => updateCoCount(event.target.value)} />
        </label>
        <div className="att-assignment-grid">
          {coNumbers.map((co, index) => {
            const assignments = assignmentsByCo[index] || [];
            return (
              <div className="att-assignment-card" key={co}>
                <div className="att-assignment-card-heading"><strong>CO{co}</strong><span>{assignments.length} assignment{assignments.length === 1 ? '' : 's'}</span></div>
                <label className="att-field">
                  <span>Number of assignments</span>
                  <input aria-label={`CO${co} number of assignments`} type="number" min="1" max="30" step="1" value={assignments.length} onChange={(event) => resizeAssignments(index, event.target.value)} />
                </label>
                <div className="att-assignment-list">
                  {assignments.map((assignment, assignmentIndex) => (
                    <div className="att-assignment-row" key={assignment.id}>
                      <label className="att-field">
                        <span>Assignment Name</span>
                        <input aria-label={`CO${co} assignment ${assignmentIndex + 1} name`} value={assignment.name} maxLength="80" onChange={(event) => updateAssignmentName(index, assignment.id, event.target.value)} />
                      </label>
                      <label className="att-field">
                        <span>Maximum Marks</span>
                        <input aria-label={`CO${co} assignment ${assignmentIndex + 1} maximum marks`} value={ASSIGNMENT_MAX_MARKS} readOnly />
                      </label>
                      <button type="button" className="att-remove-assignment" aria-label={`Remove CO${co} assignment ${assignmentIndex + 1}`} disabled={assignments.length <= 1} onClick={() => removeAssignment(index, assignment.id)}>Remove</button>
                    </div>
                  ))}
                </div>
                <button type="button" className="att-secondary-button att-add-assignment" disabled={assignments.length >= 30} onClick={() => addAssignment(index)}>+ Add Assignment</button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="att-panel">
        <StepHeading number={3} title="CO Attainment Level Configuration" detail="Set the marks threshold and percentage of students targeted at each level. Each level uses the same student target for internal and external marks." />
        <div className="att-level-grid">
          {levels.map((level, index) => (
            <div className={`att-level-card att-level-${index + 1}`} key={index}>
              <div className="att-level-title"><strong>Level {index + 1}</strong><span>× {LEVEL_MULTIPLIERS[index]} multiplier</span></div>
              <label className="att-field">
                <span>Targeted Marks (%)</span>
                <input aria-label={`Level ${index + 1} targeted marks`} type="number" min="0" max="100" step="0.5" value={level.targetedMarks} onChange={(event) => updateLevel(index, 'targetedMarks', event.target.value)} />
              </label>
              <label className="att-field">
                <span>Targeted Students</span>
                <span className="att-input-suffix"><input aria-label={`Level ${index + 1} targeted students`} type="number" min="0.1" max="100" step="0.1" value={level.targetedStudents} onChange={(event) => updateLevel(index, 'targetedStudents', event.target.value)} /><b>%</b></span>
              </label>

            </div>
          ))}
        </div>
      </section>

      <section className="att-panel">
        <StepHeading number={4} title="Attainment Weightage" detail="IA uses the configured CO assignment marks; UA uses the subject’s UA components. The weights must total 100%." />
        <div className="att-weight-config">
          <label className="att-field">
            <span>IA Weight (%)</span>
            <input aria-label="IA Weight" type="number" min="0" max="100" step="0.1" value={weights.ia} onChange={(event) => updateWeight('ia', event.target.value)} />
          </label>
          <span className="att-weight-plus">+</span>
          <label className="att-field">
            <span>UA Weight (%)</span>
            <input aria-label="UA Weight" type="number" min="0" max="100" step="0.1" value={weights.ua} onChange={(event) => updateWeight('ua', event.target.value)} />
          </label>
          <strong className={`att-weight-total ${weightageValid ? 'is-valid' : 'is-invalid'}`}>
            Total {weightTotal}%
          </strong>
        </div>
        {!weightageValid && <p className="att-inline-note">IA Weight and UA Weight must add up to exactly 100%.</p>}
      </section>

      <section className="att-panel">
        <StepHeading number={5} title="Direct and Indirect Attainment Weightage" detail="Leave the indirect weight blank to use direct attainment as the overall result. To include a course exit survey, enter its weight, the direct weight, and the survey score." />
        <div className="att-weight-config">
          <label className="att-field"><span>Indirect weight (%) · optional</span>
            <input type="number" min="0" max="100" step="any" placeholder="0" value={survey.indirect}
              onChange={e => setSurvey({ ...survey, indirect: e.target.value })} />
          </label>
          <label className="att-field"><span>Direct weight (%)</span>
            <input type="number" min="0" max="100" step="any" disabled={!includeIndirect} value={includeIndirect ? survey.direct : 100}
              onChange={e => setSurvey({ ...survey, direct: e.target.value })} />
          </label>
          {includeIndirect && <label className="att-field"><span>Course exit survey attainment (0–1)</span>
            <input type="number" min="0" max="1" step="any" value={survey.value}
              onChange={e => setSurvey({ ...survey, value: e.target.value })} />
          </label>}
        </div>
      </section>

      <section className="att-panel">
        <StepHeading number={6} title="Generate Excel Sheet" detail="The template includes the configured assignments and the external columns for this subject." />
        <p className="att-instruction">Enter roll numbers, exam seat numbers and assignment marks (0–10 or AB). Leave student names and external marks blank.</p>
        {configurationIssues.length > 0 && <p className="att-inline-note">Complete the subject, CO, assignment, level target, and weightage fields before generating.</p>}
        <button type="button" className="att-primary-button" onClick={generateExcel} disabled={isGenerating}>
          {isGenerating ? 'Generating…' : 'Generate Excel Sheet'}
        </button>
        {configurationIsCurrent && generatedWorkbookBlob && (
          <button type="button" className="att-secondary-button att-download-button" onClick={() => downloadExcel()}>Download Excel Sheet</button>
        )}
      </section>

      <section className="att-panel">
        <StepHeading number={7} title="Upload Completed Excel" detail="Match the entered seat numbers to the selected ledger, download the filled workbook for review, then submit for calculation." />
        <div className="att-upload-row">
          <label className={`att-upload-control ${!configurationIsCurrent ? 'is-disabled' : ''}`}>
            <input type="file" accept=".xlsx" aria-label="Choose completed Excel file" disabled={!configurationIsCurrent} onChange={(event) => { setMatched(null); setSelectedFile(event.target.files?.[0] || null); setResults(null); setErrorMessage(''); setSuccessMessage(''); }} />
            <span className="att-secondary-button">Choose Excel File</span>
            <span className="att-file-name">{selectedFile?.name || 'No file selected'}</span>
          </label>
          <button type="button" className="att-primary-button" onClick={calculateUploadedAttainment} disabled={!configurationIsCurrent || !selectedFile || isCalculating}>
            {isCalculating ? 'Processing…' : matched ? 'Calculate CO Attainment' : 'Match seats with ledger'}
          </button>
        </div>
        {configurationIsCurrent && matched && <button className="att-secondary-button" onClick={() => downloadExcel(true)}>Download matched workbook ({matched.records.length} students)</button>}
        {!configurationIsCurrent && <p className="att-inline-note">Generate the Excel template first. If you change the configuration, generate a new template before uploading.</p>}
      </section>

      {errorMessage && <div className="att-validation" role="alert"><strong>Unable to continue</strong><p>{errorMessage}</p></div>}
      {successMessage && <div className="att-success-message" role="status">{successMessage}</div>}

      <section className="att-panel att-results-panel">
        <StepHeading number={8} title="Final CO Attainment Results" detail="Final results are shown after the uploaded workbook has been validated and calculated." />
        {!visibleResults ? (
          <p className="att-empty-hint">Complete the workflow and calculate attainment to view the final results.</p>
        ) : (
          <>
            <div className="att-table-wrap"><table className="att-result-table">
              <thead><tr><th>Section</th>{[1,2,3].map(l => <th key={l}>Level {l} achieved (%)</th>)}<th>COA (0–1)</th></tr></thead>
              <tbody>{[...visibleResults.coResults.map(c => [`CO${c.co}`,c]), ['Internal',visibleResults.internal], ['External',visibleResults.external]].map(([name,r]) =>
                <tr key={name}><th>{name}</th>{r.levels.map((l,i) => <td key={i}>{decimal(l.percent)}%</td>)}<td>{decimal(r.coa)}</td></tr>)}</tbody>
            </table></div>
            <p className="att-overall-result">Direct CO attainment <strong>{decimal(visibleResults.direct)}</strong></p>
            <p className="att-overall-result">Overall CO attainment <strong>{decimal(visibleResults.overall)}</strong></p>
            <details><summary>Per-column calculation details</summary><p>Zero and AB count as absent. A column with no appeared students contributes zero achievement and attainment.</p><div className="att-table-wrap"><table className="att-result-table">
              <thead><tr>{['Column','Level','Total','Absent','Appeared','Target students','Required marks','Achieved','Achieved (%)','Level attainment','COA'].map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{visibleResults.columns.flatMap(c => c.levels.map((l,i) => <tr key={c.key+i}>
                {[c.label,i+1,c.total,c.absent,c.appeared,decimal(l.target),decimal(l.required),l.achieved,decimal(l.percent),decimal(l.attainment),decimal(c.coa)].map((v,k) => <td key={k}>{v}</td>)}</tr>))}</tbody>
            </table></div></details>
          </>
        )}
      </section>
    </div>
  );
}
