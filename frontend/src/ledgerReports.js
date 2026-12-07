export const reportNames = [
  'Merit list', 'Failed students', 'Subject-wise merit lists', 'Subject-wise failed lists', 'Parsed ledger'
];

export function subjectLabel(subject) {
  return subject.code ? `${subject.name} (${subject.code})` : subject.name;
}

export async function exportRankings(type, ledger, merit, failed, subjects) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  function sheet(name, title, headers, rows) {
    const ws = book.addWorksheet(name);
    ws.addRow([title, ledger.filename]);
    ws.addRow(headers).font = { bold: true };
    ws.addRows(rows);
    ws.views = [{ state: 'frozen', ySplit: 2 }];
    ws.columns.forEach((column, i) => {
      column.width = Math.min(70, Math.max(15, headers[i]?.length || 0,
        ...rows.slice(0, 100).map(row => String(row[i] ?? '').length)) + 2);
    });
  }
  if (type === 0) {
    sheet('Merit list', reportNames[type], ['Rank', 'Seat number', 'Student', 'Department', 'SGPA', 'Status'],
      merit.map((s, i) => [i + 1, s.seat_no, s.name, s.branch, s.sgpa, s.status]));
  } else if (type === 1) {
    sheet('Failed students', reportNames[type], ['Rank', 'Seat number', 'Student', 'Failed subjects', 'Subjects with grade F'],
      failed.map((s, i) => [i + 1, s.seat_no, s.name, s.subjects.length, s.subjects.map(subjectLabel).join(', ')]));
  } else {
    subjects.forEach((subject, index) => {
      const rows = type === 2 ? subject.students : subject.students.filter(s => s.grade === 'F');
      // Prefixing the sheet name keeps duplicate course titles distinct within Excel's 31-character limit.
      const shortName = subject.name.replace(/[\\/:*?\[\]']/g, ' ').trim();
      sheet(`${index + 1} ${shortName}`.slice(0, 31), subjectLabel(subject),
        ['Subject rank', 'Seat number', 'Student', 'Marks', 'Maximum', 'Grade'],
        rows.map(s => [s.rank, s.seat_no, s.name, s.marks, s.maximum, s.grade]));
    });
    if (!subjects.length) sheet('Subjects', reportNames[type], ['No recorded subjects'], []);
  }
  return book.xlsx.writeBuffer();
}
