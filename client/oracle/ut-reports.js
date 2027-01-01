import { t } from '../preferences';
import { highlightSql } from '../sql-highlight';

function xmlRoot(xml, name) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.documentElement.tagName !== name || doc.querySelector('parsererror'))
    throw new Error(t('ut.invalid', { name }));
  return doc.documentElement;
}

export function results(xml) {
  const root = xmlRoot(xml, 'testsuites');
  const tests = Array.from(root.querySelectorAll('testcase'), (node) => {
    const issue = node.querySelector('failure, error, skipped');
    const status = issue?.tagName ?? 'passed';
    return {
      status,
      name: node.getAttribute('name'),
      suite:
        node.getAttribute('classname') || node.parentNode.getAttribute('name'),
      time: node.getAttribute('time'),
      assertions: node.getAttribute('assertions'),
      detail: [
        issue?.getAttribute('message'),
        issue?.textContent.trim(),
        node.querySelector('system-out')?.textContent.trim(),
        node.querySelector('system-err')?.textContent.trim(),
      ]
        .filter(Boolean)
        .join('\n'),
    };
  });
  const counts = {
    all: tests.length,
    passed: 0,
    failure: 0,
    error: 0,
    skipped: 0,
  };
  for (const test of tests) counts[test.status]++;
  const output = [...root.querySelectorAll('system-out, system-err')]
    .filter((node) => !node.closest('testcase'))
    .map((node) => node.textContent.trim())
    .filter(Boolean)
    .join('\n');
  return { tests, counts, output, time: root.getAttribute('time') };
}

export function percent({ covered, total }) {
  return total ? Math.round((1000 * covered) / total) / 10 + '%' : '—';
}

export function coverageReport(xml) {
  const root = xmlRoot(xml, 'coverage');
  const summary = { covered: 0, total: 0 };
  const files = Array.from(root.querySelectorAll('file'), (file) => {
    const path = file.getAttribute('path');
    const lines = new Map();
    for (const line of file.querySelectorAll('lineToCover')) {
      const n = Number(line.getAttribute('lineNumber'));
      if (Number.isSafeInteger(n) && n > 0)
        lines.set(n, line.getAttribute('covered') === 'true');
    }
    const covered = [...lines.values()].filter(Boolean).length;
    summary.covered += covered;
    summary.total += lines.size;
    return { path, lines, covered, total: lines.size };
  });
  return { ...summary, files };
}

export function sourceRequest(path, schema) {
  const pattern = /^(package body|type body|function|procedure|trigger) (.+)$/i;
  const match = pattern.exec(path);
  const [owner, name, extra] = match?.[2].toUpperCase().split('.') ?? [];
  if (!name || extra !== undefined || owner !== schema.toUpperCase())
    return null;
  return { action: 'source', schema, type: match[1].toUpperCase(), name };
}

export function sourceLines(file, rows) {
  const text = rows.map((row) => row.text?.replace(/[\r\n]+$/, '') ?? '');
  const html = highlightSql(text.join('\n'), 'oracle', true).split('\n');
  return rows.map(({ line }, i) => ({
    line,
    html: html[i],
    hit: file.lines.get(line),
  }));
}

export function downloadReport(xml, name) {
  const link = document.createElement('a');
  const blob = new Blob([xml], { type: 'application/xml;charset=UTF-8' });
  link.href = URL.createObjectURL(blob);
  link.download = name + '.xml';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
