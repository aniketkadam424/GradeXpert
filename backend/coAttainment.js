const practical = ['termWork', 'oral', 'practical'];
const theory = ['insem', 'endsem'];

export function prepareSubject(rows, subjectCode) {
  const components = {};
  const students = [];
  const seen = new Set();
  for (const row of rows) {
    const seat = row.seat_no.trim().toUpperCase();
    if (seen.has(seat)) throw Error('Duplicate seat and subject records in the ledger: ' + seat);
    seen.add(seat);
    const marks = {};
    for (const [key, raw] of Object.entries(row.external_components || {})) {
      const [score, denominator] = String(raw).split('/');
      const max = Number(denominator);
      components[key] ??= { maxMarks: null };
      if (max > 0) {
        if (components[key].maxMarks && components[key].maxMarks !== max) throw Error('Inconsistent maximum for ' + key);
        components[key].maxMarks = max;
      }
      marks[key] = /^ABS?$/i.test(score) ? 'AB' : Number(score);
    }
    students.push({ seat, name: row.name, marks });
  }
  const keys = practical.some(key => components[key]) ? practical : theory;
  const selected = Object.fromEntries(keys.filter(key => components[key]).map(key => [key, components[key]]));
  if (!Object.keys(selected).length) throw Error('No named assessment components found. Reprocess the original PDF if this is an older upload.');
  if (Object.values(selected).some(c => !c.maxMarks)) throw Error('A component maximum is missing in the ledger.');
  return { subjectCode, subjectName: rows[0].subjectName, components: selected, students };
}

function percentage(value, positive = false) {
  if (!Number.isFinite(value) || value < 0 || value > 100 || (positive && !value)) throw Error('Invalid percentage.');
  return value;
}
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

export function calculateCO(config, entries, subject) {
  if (!entries?.length || !config.outcomes?.length || config.levels?.length !== 3) throw Error('Incomplete attainment configuration.');
  const { weights } = config;
  const indirectWeight = config.survey?.indirect;
  const survey = indirectWeight == null || indirectWeight === '' || indirectWeight === 0 ? null : config.survey;
  if (percentage(weights.ia) + percentage(weights.ua) !== 100) throw Error('IA and UA weights must total 100%.');
  if (survey && (!Number.isFinite(survey.value) || survey.value < 0 || survey.value > 1 ||
      percentage(survey.direct) + percentage(survey.indirect) !== 100)) throw Error('Check the survey score and weights.');
  const bySeat = new Map(subject.students.map(s => [s.seat, s]));
  const seen = new Set();
  const rows = entries.map(r => {
    const seat = String(r.seat).trim().toUpperCase();
    const student = bySeat.get(seat);
    if (!student || seen.has(seat)) throw Error('Unmatched or duplicate seat: ' + seat);
    seen.add(seat);
    return { internal: r.marks, external: student.marks };
  });
  function column(key, label, max, section) {
    const values = rows.map(r => r[section][key]);
    if (values.some(v => v !== 'AB' && (!Number.isFinite(v) || v < 0 || v > max))) throw Error('Missing or invalid marks for ' + label);
    const appeared = values.filter(v => typeof v === 'number' && v > 0);
    const levels = config.levels.map((l, i) => {
      const required = max * percentage(l.targetedMarks) / 100;
      const target = appeared.length * percentage(l.targetedStudents, true) / 100;
      const achieved = appeared.filter(v => v >= required).length;
      return { required, target, achieved, percent: appeared.length ? 100 * achieved / appeared.length : 0,
        attainment: target ? Math.min(1, achieved / target) * (i + 1) : 0 };
    });
    return { key, label, total: rows.length, absent: rows.length - appeared.length, appeared: appeared.length,
      levels, coa: levels.reduce((sum, l) => sum + l.attainment, 0) / 6 };
  }
  function summarize(columns) {
    return { coa: mean(columns.map(c => c.coa)), levels: config.levels.map((_, i) => ({
      percent: mean(columns.map(c => c.levels[i].percent)), attainment: mean(columns.map(c => c.levels[i].attainment))
    })) };
  }
  const columns = [];
  const coResults = config.outcomes.map(co => {
    if (!co.assignments.length) throw Error('Each CO needs at least one assignment.');
    const group = co.assignments.map(a => column(a.key, `CO${co.co} · ${a.name}`, 10, 'internal'));
    columns.push(...group);
    return { co: co.co, ...summarize(group) };
  });
  const externalColumns = Object.entries(subject.components).map(([key, c]) => column(key, key, c.maxMarks, 'external'));
  const internal = summarize(coResults);
  const external = summarize(externalColumns);
  const direct = (internal.coa * weights.ia + external.coa * weights.ua) / 100;
  return { columns: [...columns, ...externalColumns], coResults, internal, external, direct,
    overall: survey ? (direct * survey.direct + survey.value * survey.indirect) / 100 : direct };
}
