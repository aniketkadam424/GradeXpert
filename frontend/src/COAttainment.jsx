import React, { useMemo, useRef, useState } from 'react';
import './COAttainment.css';

const LEVEL_MULTIPLIERS = [1, 2, 3];
const ASSIGNMENT_MAX_MARKS = 10;
const TEMPLATE_TITLE = 'COURSE OUTCOME ATTAINMENT';
const STUDENT_HEADERS = ['Sr. No.', 'Roll No', 'Batch', 'Exam Seat No', 'Name of the Student'];
const GROUP_HEADER_ROW = 6;
const COLUMN_HEADER_ROW = 7;
const MAX_MARKS_ROW = 8;
const STUDENT_START_ROW = 9;
const SUBJECT_UA_CODES = { termWork: 'TW', oral: 'OR', practical: 'PR' };
const FORMAT_OPTIONS = [
  { id: 'term-work', title: 'Only Term Work', components: [{ key: 'termWork', label: 'Term Work', shortLabel: 'TW' }] },
  { id: 'oral', title: 'Only Oral', components: [{ key: 'oral', label: 'Oral', shortLabel: 'Oral' }] },
  { id: 'oral-term-work', title: 'Oral + Term Work', components: [{ key: 'oral', label: 'Oral', shortLabel: 'Oral' }, { key: 'termWork', label: 'Term Work', shortLabel: 'TW' }] },
  { id: 'practical', title: 'Only Practical', components: [{ key: 'practical', label: 'Practical', shortLabel: 'Practical' }] },
  { id: 'practical-term-work', title: 'Practical + Term Work', components: [{ key: 'practical', label: 'Practical', shortLabel: 'Practical' }, { key: 'termWork', label: 'Term Work', shortLabel: 'TW' }] }
];
const INITIAL_LEVELS = [
  { targetedMarks: 4, targetedStudents: 90 },
  { targetedMarks: 6, targetedStudents: 70 },
  { targetedMarks: 8, targetedStudents: 50 }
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

function calculateAttainment(records, levels, getMarks) {
  if (!records.length) return null;
  const levelAttainments = levels.map((level, index) => {
    const achieved = records.filter((record) => getMarks(record) >= Number(level.targetedMarks)).length;
    const achievedPercent = achieved / records.length * 100;
    return Number(level.targetedStudents) > 0
      ? achievedPercent / Number(level.targetedStudents) * LEVEL_MULTIPLIERS[index]
      : null;
  });
  if (!levelAttainments.every(Number.isFinite)) return null;
  return levelAttainments.reduce((total, value) => total + value, 0) / 6;
}

function makeConfiguration(format, assignmentLists, subjectCode, subjectMetadata, levels, weights, academicInfo) {
  const outcomes = assignmentLists.map((assignments, index) => ({
    co: index + 1,
    assignments: assignments.map((assignment) => ({
      key: assignment.id,
      name: assignment.name.trim(),
      maxMarks: ASSIGNMENT_MAX_MARKS
    }))
  }));
  return {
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

function workbookHeaders(configuration) {
  return [
    ...STUDENT_HEADERS,
    ...configuration.outcomes.flatMap((outcome) => outcome.assignments.map((assignment) => assignment.name)),
    ...configuration.components.map((component) => `SPPU ${component.sppuCode}`)
  ];
}

function setCellStyle(cell, style) {
  cell.font = { name: 'Arial', size: 10, ...style.font };
  if (style.fill) cell.fill = style.fill;
  if (style.alignment) cell.alignment = style.alignment;
  if (style.border) cell.border = style.border;
}

async function createWorkbook(configuration) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GradeXpert';
  workbook.subject = 'Course Outcome Attainment';
  workbook.title = TEMPLATE_TITLE;

  const worksheet = workbook.addWorksheet('CO Attainment');
  const headers = workbookHeaders(configuration);
  const lastColumn = headers.length;
  const lastColumnLetter = worksheet.getColumn(lastColumn).letter;
  const mergedInfoRow = (rowNumber, value, style = {}) => {
    worksheet.mergeCells(rowNumber, 1, rowNumber, lastColumn);
    const cell = worksheet.getCell(rowNumber, 1);
    cell.value = value;
    cell.font = { name: 'Arial', size: 10, ...style.font };
    cell.alignment = { horizontal: 'center', vertical: 'middle', ...style.alignment };
    if (style.fill) cell.fill = style.fill;
    worksheet.getRow(rowNumber).height = style.height || 21;
  };
  mergedInfoRow(1, configuration.institutionName || 'Institution: ______________________________', {
    font: { size: 14, bold: true, color: { argb: 'FF172033' } }, height: 25
  });
  mergedInfoRow(2, `Department: ${configuration.departmentName || '______________________________'}`, {
    font: { size: 12, bold: true, color: { argb: 'FF172033' } }
  });
  mergedInfoRow(3, `Subject Code: ${configuration.subjectCode || '________________'}    Subject: ${configuration.subjectName || '______________________________'}`, {
    font: { size: 11, bold: true, color: { argb: 'FF172033' } }
  });
  mergedInfoRow(4, `Class: ${configuration.className || '________________'}    Assessment Format: ${configuration.formatTitle}`, {
    font: { size: 11, bold: true, color: { argb: 'FF172033' } }
  });
  mergedInfoRow(5, `${TEMPLATE_TITLE} — ${configuration.formatTitle}`, {
    font: { size: 13, bold: true, color: { argb: 'FFFFFFFF' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17365D' } },
    height: 27
  });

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

  headers.forEach((header, index) => {
    const headerCell = worksheet.getCell(COLUMN_HEADER_ROW, index + 1);
    headerCell.value = header;
    setCellStyle(headerCell, {
      font: { bold: true, color: { argb: 'FFFFFFFF' } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } },
      alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }
    });
    if (index >= STUDENT_HEADERS.length + configuration.outcomes.reduce((sum, outcome) => sum + outcome.assignments.length, 0)) {
      const component = configuration.components[index - STUDENT_HEADERS.length - configuration.outcomes.reduce((sum, outcome) => sum + outcome.assignments.length, 0)];
      worksheet.getCell(MAX_MARKS_ROW, index + 1).value = component.maxMarks ?? `SPPU ${component.sppuCode} maximum unavailable`;
    } else if (index >= STUDENT_HEADERS.length) {
      worksheet.getCell(MAX_MARKS_ROW, index + 1).value = ASSIGNMENT_MAX_MARKS;
    }
  });
  for (let index = 1; index <= lastColumn; index += 1) {
    setCellStyle(worksheet.getCell(GROUP_HEADER_ROW, index), {
      font: { bold: true, color: { argb: 'FFFFFFFF' } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } },
      alignment: { horizontal: 'center', vertical: 'middle' }
    });
    for (const rowNumber of [GROUP_HEADER_ROW, COLUMN_HEADER_ROW, MAX_MARKS_ROW]) {
      worksheet.getCell(rowNumber, index).border = {
        top: { style: 'thin', color: { argb: 'FF303030' } },
        left: { style: 'thin', color: { argb: 'FF303030' } },
        bottom: { style: 'thin', color: { argb: 'FF303030' } },
        right: { style: 'thin', color: { argb: 'FF303030' } }
      };
      worksheet.getCell(rowNumber, index).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }
  }
  worksheet.getRow(GROUP_HEADER_ROW).height = 23;
  worksheet.getRow(COLUMN_HEADER_ROW).height = 28;
  worksheet.getRow(MAX_MARKS_ROW).height = 22;
  worksheet.getRow(MAX_MARKS_ROW).font = { name: 'Arial', size: 10, bold: true };
  worksheet.columns = headers.map((header, index) => ({
    width: index === 4 ? 28 : index < STUDENT_HEADERS.length ? 16 : Math.min(28, Math.max(12, header.length + 2))
  }));

  const firstMarkColumn = STUDENT_HEADERS.length + 1;
  const lastMarkColumn = lastColumn;
  const assignmentCount = configuration.outcomes.reduce((sum, outcome) => sum + outcome.assignments.length, 0);
  for (let rowNumber = STUDENT_START_ROW; rowNumber <= STUDENT_START_ROW + 99; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    for (let markColumn = firstMarkColumn; markColumn <= lastMarkColumn; markColumn += 1) {
      const markIndex = markColumn - firstMarkColumn;
      const maxMarks = markIndex < assignmentCount
        ? ASSIGNMENT_MAX_MARKS
        : configuration.components[markIndex - assignmentCount].maxMarks;
      if (maxMarks === null) {
        row.getCell(markColumn).dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          formulae: [0],
          showErrorMessage: true,
          errorTitle: 'Invalid marks',
          error: 'Enter a non-negative numeric mark.'
        };
        continue;
      }
      row.getCell(markColumn).dataValidation = {
        type: 'decimal',
        operator: 'between',
        formulae: [0, maxMarks],
        showErrorMessage: true,
        errorTitle: 'Invalid marks',
        error: `Enter a mark from 0 to ${maxMarks}.`
      };
    }
  }
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber < STUDENT_START_ROW) return;
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      if (columnNumber > lastColumn) return;
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD0D0D0' } },
        left: { style: 'thin', color: { argb: 'FFD0D0D0' } },
        bottom: { style: 'thin', color: { argb: 'FFD0D0D0' } },
        right: { style: 'thin', color: { argb: 'FFD0D0D0' } }
      };
    });
  });
  worksheet.autoFilter = { from: { row: COLUMN_HEADER_ROW, column: 1 }, to: { row: COLUMN_HEADER_ROW, column: lastColumn } };
  worksheet.views = [{ state: 'frozen', xSplit: 1, ySplit: MAX_MARKS_ROW }];

  const configSheet = workbook.addWorksheet('_CO_CONFIG');
  configSheet.state = 'veryHidden';
  configSheet.getCell('A1').value = JSON.stringify(configuration);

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

async function readCompletedWorkbook(file, configuration) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const worksheet = workbook.getWorksheet('CO Attainment');
  if (!worksheet) throw new Error('The workbook must include the "CO Attainment" sheet.');

  const storedConfiguration = workbook.getWorksheet('_CO_CONFIG')?.getCell('A1').value;
  if (storedConfiguration !== JSON.stringify(configuration)) {
    throw new Error('This workbook does not match the currently generated configuration. Download a fresh template and enter the marks again.');
  }
  if (!textValue(worksheet.getCell('A5').value).startsWith(TEMPLATE_TITLE)) {
    throw new Error('The workbook title is missing or has been changed. Please use the generated template.');
  }

  const headers = workbookHeaders(configuration);
  for (let index = 0; index < headers.length; index += 1) {
    if (textValue(worksheet.getCell(COLUMN_HEADER_ROW, index + 1).value) !== headers[index]) {
      throw new Error(`Expected column "${headers[index]}" in column ${index + 1}. Please use the generated template without changing its headers.`);
    }
  }

  let column = STUDENT_HEADERS.length + 1;
  for (const outcome of configuration.outcomes) {
    if (textValue(worksheet.getCell(GROUP_HEADER_ROW, column).value) !== `CO${outcome.co}`) {
      throw new Error(`The CO${outcome.co} assignment group is missing or has been changed.`);
    }
    column += outcome.assignments.length;
  }
  if (textValue(worksheet.getCell(GROUP_HEADER_ROW, column).value) !== 'UA') {
    throw new Error('The UA component group is missing or has been changed.');
  }
  let maxMarksColumn = STUDENT_HEADERS.length + 1;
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

  const assignmentCount = configuration.outcomes.reduce((sum, outcome) => sum + outcome.assignments.length, 0);
  const assignmentList = configuration.outcomes.flatMap((outcome) => outcome.assignments);
  const records = [];
  const issues = [];
  for (let rowNumber = STUDENT_START_ROW; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const values = headers.map((_, index) => readCellValue(row.getCell(index + 1)));
    if (values.slice(1).every((value) => textValue(value) === '')) continue;

    const rollNo = textValue(values[1]);
    const studentName = textValue(values[4]);
    if (!rollNo) issues.push(`Row ${rowNumber}: Roll No is required.`);
    if (!studentName) issues.push(`Row ${rowNumber}: Name of the Student is required.`);

    const marks = {};
    headers.slice(STUDENT_HEADERS.length).forEach((header, index) => {
      const value = parseNumber(values[STUDENT_HEADERS.length + index]);
      const maxMarks = index < assignmentCount
        ? ASSIGNMENT_MAX_MARKS
        : configuration.components[index - assignmentCount].maxMarks;
      if (value === null) issues.push(`Row ${rowNumber}: enter a numeric mark for ${header}.`);
      else if (value < 0 || (maxMarks !== null && value > maxMarks)) {
        issues.push(`Row ${rowNumber}: ${header} must be between 0 and ${maxMarks ?? 'the available SPPU maximum'}.`);
      }
      else marks[index < assignmentCount
        ? assignmentList[index].key
        : configuration.components[index - assignmentCount].key] = value;
    });
    if (rollNo && studentName && Object.keys(marks).length === headers.length - STUDENT_HEADERS.length) {
      records.push({ rollNo, studentName, marks });
    }
  }

  if (issues.length) throw new Error(`Please correct the uploaded workbook:\n${issues.slice(0, 12).join('\n')}${issues.length > 12 ? `\nAnd ${issues.length - 12} more issue(s).` : ''}`);
  if (!records.length) throw new Error('No student rows were found. Enter student information and marks in the generated workbook before uploading.');
  return records;
}

function calculateResults(records, configuration) {
  const assignments = configuration.outcomes.map((outcome) => ({
    co: outcome.co,
    attainment: outcome.assignments.map((assignment) => calculateAttainment(
      records,
      configuration.levels,
      (record) => record.marks[assignment.key]
    )).filter(Number.isFinite)
  }));
  const coResults = assignments.map((outcome) => {
    const assignmentAttainment = outcome.attainment.length
      ? outcome.attainment.reduce((total, value) => total + value, 0) / outcome.attainment.length
      : null;
    return { co: outcome.co, assignmentAttainment };
  });
  const componentResults = configuration.components.map((component) => ({
    key: component.key,
    label: component.label,
    attainment: calculateAttainment(
      records,
      configuration.levels,
      (record) => record.marks[component.key]
    )
  }));
  const uaAttainment = componentResults.length
    ? componentResults.reduce((total, component) => total + component.attainment, 0) / componentResults.length
    : null;
  const finalResults = coResults.map((result) => ({
    co: result.co,
    attainment: Number.isFinite(result.assignmentAttainment) && Number.isFinite(uaAttainment)
      ? result.assignmentAttainment * configuration.weights.ia / 100 + uaAttainment * configuration.weights.ua / 100
      : null
  }));
  const overall = finalResults.length && finalResults.every((result) => Number.isFinite(result.attainment))
    ? finalResults.reduce((total, result) => total + result.attainment, 0) / finalResults.length
    : null;
  return { coResults, componentResults, finalResults, overall };
}

export default function COAttainment({ subjectMetadata = null, institutionName = '', departmentName = '' }) {
  const [formatId, setFormatId] = useState('');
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

  const format = FORMAT_OPTIONS.find((option) => option.id === formatId);
  const matchingSubjectMetadata = subjectMetadata?.subjectCode === subjectCode.trim() ? subjectMetadata : null;
  const safeCoCount = Number.isInteger(Number(coCount)) && Number(coCount) > 0
    ? Math.min(20, Number(coCount))
    : 0;
  const coNumbers = useMemo(() => Array.from({ length: safeCoCount }, (_, index) => index + 1), [safeCoCount]);
  const configuration = useMemo(
    () => format ? makeConfiguration(
      format,
      assignmentsByCo.slice(0, safeCoCount),
      subjectCode.trim(),
      matchingSubjectMetadata,
      levels,
      weights,
      { institutionName, departmentName }
    ) : null,
    [format, safeCoCount, assignmentsByCo, subjectCode, matchingSubjectMetadata, levels, weights, institutionName, departmentName]
  );
  const weightTotal = Math.round((Number(weights.ia) + Number(weights.ua)) * 100) / 100;
  const weightageValid = Number.isFinite(weightTotal) && Math.abs(weightTotal - 100) <= 0.001;
  const configurationIssues = useMemo(() => {
    const issues = [];
    if (!Number.isInteger(Number(coCount)) || Number(coCount) < 1 || Number(coCount) > 20) {
      issues.push('Configure between 1 and 20 course outcomes.');
    }
    if (!subjectCode.trim()) issues.push('Enter a subject code.');
    if (!format) issues.push('Select an assessment format.');
    assignmentsByCo.slice(0, safeCoCount).forEach((assignments, index) => {
      const co = index + 1;
      if (assignments.length < 1) issues.push(`CO${co} must have at least one assignment.`);
      const namedAssignments = assignments.map((assignment) => assignment.name.trim());
      if (namedAssignments.some((name) => !name)) issues.push(`CO${co} assignment names cannot be empty.`);
      if (new Set(namedAssignments.map((name) => name.toLocaleLowerCase())).size !== namedAssignments.length) {
        issues.push(`CO${co} assignment names must be unique.`);
      }
    });
    format?.components.forEach((component) => {
      const maxMarks = matchingSubjectMetadata?.components?.[component.key]?.maxMarks;
      if (maxMarks !== undefined && (!Number.isFinite(Number(maxMarks)) || Number(maxMarks) <= 0)) {
        issues.push(`${component.label} maximum marks returned for subject ${subjectCode} are invalid.`);
      }
    });
    levels.forEach((level, index) => {
      const marks = Number(level.targetedMarks);
      const students = Number(level.targetedStudents);
      if (!Number.isFinite(marks) || marks < 0) issues.push(`Level ${index + 1} targeted marks must be 0 or greater.`);
      if (!Number.isFinite(students) || students <= 0 || students > 100) issues.push(`Level ${index + 1} targeted students must be greater than 0% and no more than 100%.`);
    });
    const iaWeight = Number(weights.ia);
    const uaWeight = Number(weights.ua);
    if (!Number.isFinite(iaWeight) || iaWeight < 0 || iaWeight > 100 || !Number.isFinite(uaWeight) || uaWeight < 0 || uaWeight > 100 || !weightageValid) {
      issues.push('IA Weight and UA Weight must add up to exactly 100%.');
    }
    return issues;
  }, [format, coCount, assignmentsByCo, safeCoCount, matchingSubjectMetadata, subjectCode, levels, weights, weightageValid]);
  const configurationIsCurrent = Boolean(
    configuration && generatedConfiguration && JSON.stringify(configuration) === JSON.stringify(generatedConfiguration)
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
      setSuccessMessage('Excel template generated. Download it, fill in student information and marks, then upload the completed file.');
    } catch (error) {
      setErrorMessage(`Could not generate the Excel workbook: ${error.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadExcel = () => {
    if (!configurationIsCurrent || !generatedWorkbookBlob) return;
    const url = URL.createObjectURL(generatedWorkbookBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'GradeXpert_CO_Attainment_Template.xlsx';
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
      const records = await readCompletedWorkbook(selectedFile, generatedConfiguration);
      setResults(calculateResults(records, generatedConfiguration));
      setSuccessMessage(`Attainment calculated from ${records.length} student record${records.length === 1 ? '' : 's'}.`);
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
        {['Subject', 'Format', 'COs & Assignments', 'Level Targets', 'Weightage', 'Generate Excel', 'Upload & Calculate', 'Results'].map((step, index) => (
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
            <input aria-label="Subject Code" type="text" value={subjectCode} maxLength="20" placeholder="e.g. 404194" onChange={(event) => setSubjectCode(event.target.value)} />
          </label>
          <div className={`att-subject-lookup ${matchingSubjectMetadata ? 'is-available' : ''}`} role="status">
            {matchingSubjectMetadata
              ? `Subject information found: ${matchingSubjectMetadata.subjectName || subjectCode}${format ? ` · ${format.components.map((component) => `${component.label}: ${matchingSubjectMetadata.components?.[component.key]?.maxMarks ?? 'SPPU maximum unavailable'}`).join(' · ')}` : ''}`
              : 'SPPU subject lookup is not connected in this project yet. UA maximum marks will be labeled as unavailable in the template until subject metadata is supplied.'}
          </div>
        </div>
      </section>

      <section className="att-panel">
        <StepHeading number={2} title="Select Assessment Format" detail="Choose the UA assessment components included in your Excel template." />
        <div className="att-format-grid">
          {FORMAT_OPTIONS.map((option) => (
            <label className={`att-format-card ${formatId === option.id ? 'is-selected' : ''}`} key={option.id}>
              <input type="radio" name="assessment-format" value={option.id} checked={formatId === option.id} onChange={() => setFormatId(option.id)} />
              <span className="att-radio-mark" aria-hidden="true" />
              <span><strong>{option.title}</strong><small>{option.components.map((component) => component.label).join(' + ')} marks</small></span>
            </label>
          ))}
        </div>
      </section>

      <section className="att-panel">
        <StepHeading number={3} title="CO Configuration & Assignments" detail="Set the number of course outcomes and how many assignments map to each one. Assignment maximum marks are fixed at 10." />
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
        <StepHeading number={4} title="CO Attainment Level Configuration" detail="Set the marks threshold and percentage of students targeted at each level. Multipliers are fixed." />
        <div className="att-level-grid">
          {levels.map((level, index) => (
            <div className={`att-level-card att-level-${index + 1}`} key={index}>
              <div className="att-level-title"><strong>Level {index + 1}</strong><span>× {LEVEL_MULTIPLIERS[index]} multiplier</span></div>
              <label className="att-field">
                <span>Targeted Marks</span>
                <input aria-label={`Level ${index + 1} targeted marks`} type="number" min="0" step="0.5" value={level.targetedMarks} onChange={(event) => updateLevel(index, 'targetedMarks', event.target.value)} />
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
        <StepHeading number={5} title="Attainment Weightage" detail="IA uses the configured CO assignment marks; UA uses the selected SPPU components. The weights must total 100%." />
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
        <StepHeading number={6} title="Generate Excel Sheet" detail="The workbook uses an academic ledger layout with dynamic CO assignment groups and selected UA components." />
        <p className="att-instruction">Download the Excel sheet, enter the student information and marks, save the file, and upload the completed file for CO attainment calculation.</p>
        {configurationIssues.length > 0 && <p className="att-inline-note">Complete the subject, format, CO, assignment, level target, and weightage fields before generating.</p>}
        <button type="button" className="att-primary-button" onClick={generateExcel} disabled={isGenerating}>
          {isGenerating ? 'Generating…' : 'Generate Excel Sheet'}
        </button>
        {configurationIsCurrent && generatedWorkbookBlob && (
          <button type="button" className="att-secondary-button att-download-button" onClick={downloadExcel}>Download Excel Sheet</button>
        )}
      </section>

      <section className="att-panel">
        <StepHeading number={7} title="Upload Completed Excel" detail="Upload the completed workbook generated for this configuration. Student marks are read from the uploaded Excel file." />
        <div className="att-upload-row">
          <label className={`att-upload-control ${!configurationIsCurrent ? 'is-disabled' : ''}`}>
            <input type="file" accept=".xlsx" aria-label="Choose completed Excel file" disabled={!configurationIsCurrent} onChange={(event) => { setSelectedFile(event.target.files?.[0] || null); setResults(null); setErrorMessage(''); setSuccessMessage(''); }} />
            <span className="att-secondary-button">Choose Excel File</span>
            <span className="att-file-name">{selectedFile?.name || 'No file selected'}</span>
          </label>
          <button type="button" className="att-primary-button" onClick={calculateUploadedAttainment} disabled={!configurationIsCurrent || !selectedFile || isCalculating}>
            {isCalculating ? 'Calculating…' : 'Calculate CO Attainment'}
          </button>
        </div>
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
            <div className="att-result-section">
              <h3>CO Attainment for Individual COs</h3>
              <div className="table-responsive att-table-wrap">
                <table className="att-result-table">
                  <thead><tr><th>Course Outcome</th><th>CO Attainment</th></tr></thead>
                  <tbody>{visibleResults.coResults.map((result) => <tr key={result.co}><td>CO{result.co}</td><td>{decimal(result.assignmentAttainment)}</td></tr>)}</tbody>
                </table>
              </div>
            </div>
            <div className="att-result-section">
              <h3>CO Attainment for All UA Components</h3>
              <div className="table-responsive att-table-wrap">
                <table className="att-result-table">
                  <thead><tr><th>UA Component</th><th>Attainment</th></tr></thead>
                  <tbody>{visibleResults.componentResults.map((result) => <tr key={result.key}><td>{result.label}</td><td>{decimal(result.attainment)}</td></tr>)}</tbody>
                </table>
              </div>
            </div>
            <div className="att-result-section">
              <h3>Final CO Attainment</h3>
              <div className="table-responsive att-table-wrap">
                <table className="att-result-table">
                  <thead><tr><th>Course Outcome</th><th>Final Attainment</th></tr></thead>
                  <tbody>{visibleResults.finalResults.map((result) => <tr key={result.co}><td>CO{result.co}</td><td>{decimal(result.attainment)}</td></tr>)}</tbody>
                </table>
              </div>
              <div className="att-overall-result"><span>Overall Final Attainment</span><strong>{decimal(visibleResults.overall)}</strong></div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
