import test from 'node:test';
import assert from 'node:assert/strict';
import { failsSeverityGate, renderReport } from '../src/report.mjs';

const fixture = {
  input: {
    mode: 'url',
    status: 200,
    url: 'https://user:fake-secret@sample.example.test/private-route?token=not-a-real-key#frag',
    html: '<html>private-body-marker</html>',
    headers: { 'set-cookie': 'sensitive-cookie-marker' },
    limitations: ['private-input-limitation-marker']
  },
  parsed: {
    title: 'private-title-marker',
    visibleText: 'private-visible-marker',
    elements: [{ tag: 'h1', text: 'private-element-marker' }],
    diagnostics: ['private-diagnostic-marker']
  },
  findings: [
    { id: 'title-present', category: 'seo', status: 'pass', severity: 'info', message: 'Title element present.', evidence: '1 title element.', recommendation: 'Review title relevance.' },
    { id: 'alt-missing', category: 'accessibility', status: 'fail', severity: 'medium', message: 'Missing image alternatives.', evidence: '2 images with absent alt attributes.', recommendation: 'Provide appropriate alternatives.' },
    { id: 'index-state', category: 'seo', status: 'unverified', severity: 'info', message: 'Provider index state unverified.', evidence: 'No search provider evidence.', recommendation: 'Verify separately if authorized.' },
    { id: 'header-note', category: 'security', status: 'not_applicable', severity: 'info', message: 'Not applicable to this input.', evidence: '', recommendation: '' }
  ]
};

const privateMarkers = [
  'sample.example.test', 'private-route', 'fake-secret', 'not-a-real-key',
  'private-body-marker', 'sensitive-cookie-marker', 'private-input-limitation-marker',
  'private-title-marker', 'private-visible-marker', 'private-element-marker', 'private-diagnostic-marker'
];

test('versioned JSON exposes only controlled observations and complete summary', () => {
  const serialized = renderReport(fixture, 'json');
  const report = JSON.parse(serialized);
  assert.deepEqual(Object.keys(report), ['schemaVersion', 'mode', 'httpStatus', 'summary', 'findings', 'limitations']);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.mode, 'url');
  assert.equal(report.httpStatus, 200);
  assert.deepEqual(report.summary, { total: 4, pass: 1, fail: 1, not_applicable: 1, unverified: 1 });
  assert.deepEqual(report.findings.map((f) => f.id), ['alt-missing', 'index-state', 'title-present', 'header-note']);
  assert.ok(report.limitations.some((s) => s.includes('Parser diagnostics')));
  assert.ok(report.limitations.some((s) => s.includes('additional limitations')));
  for (const marker of privateMarkers) assert.ok(!serialized.includes(marker), marker);
});

test('report output deterministic across reordered findings without mutating input', () => {
  const reversed = fixture.findings.slice().reverse();
  for (const format of ['json', 'markdown']) {
    assert.equal(renderReport(fixture, format), renderReport({ ...fixture, findings: reversed }, format));
  }
  assert.equal(fixture.findings[0].id, 'title-present');
});

test('Markdown has evidence, limitations and no raw document metadata', () => {
  const rendered = renderReport(fixture);
  assert.match(rendered, /^# Voss Site Audit\n/);
  assert.match(rendered, /Failed observations: 1/);
  assert.match(rendered, /2 images with absent alt attributes/);
  assert.match(rendered, /No complete accessibility conformance assessment/);
  assert.match(rendered, /does not establish search indexing, ranking, traffic, or AI citations/);
  for (const marker of privateMarkers) assert.ok(!rendered.includes(marker), marker);
  assert.doesNotMatch(rendered, /<html>/);
});

test('local file mode cannot accidentally claim a live HTTP status', () => {
  const serialized = renderReport({ input: { mode: 'file', status: 200, file: '/home/example/sensitive.html' }, parsed: {}, findings: [] }, 'json');
  const report = JSON.parse(serialized);
  assert.equal(report.httpStatus, null);
  assert.match(report.limitations[0], /no HTTP requests/);
  assert.equal(report.summary.total, 0);
  assert.ok(!serialized.includes('sensitive.html'));
  assert.match(renderReport({ input: { mode: 'file' }, parsed: {}, findings: [] }), /does not establish that the page is free of issues/);
});

test('finding text redacts common credential, URL, path, email and injection patterns', () => {
  const dangerous = [
    'https://example.test/private-marker?access_token=fake-marker#anchor',
    'Token: abc, Authorization=secret-marker',
    'contact fake-address@example.test',
    'contact fake-address&#64;example&#46;test',
    'Cookie=sensitive-marker',
    'Bearer fake-bearer-marker',
    'path /home/example/private-marker',
    'path C:\\Users\\example\\private-marker',
    'host 127.0.0.1',
    'key sk-proj-artificialstringnotarealkey',
    'https&#58;&#47;&#47;example.test/secret-marker'
  ];
  const findings = dangerous.map((value, i) => ({
    id: 'synthetic-' + i, category: 'seo', status: 'unverified', severity: 'info',
    message: value, evidence: value, recommendation: value
  }));
  const result = renderReport({ ...fixture, findings }, 'json');
  for (const value of dangerous) assert.ok(!result.includes(value));
  for (const marker of ['private-marker', 'fake-marker', 'secret-marker', 'fake-address', 'sensitive-marker', 'fake-bearer-marker', 'artificialstringnotarealkey', '127.0.0.1']) {
    assert.ok(!result.includes(marker), marker);
  }
  assert.ok(JSON.parse(result).findings.every((f) => f.evidence === '[potentially sensitive text omitted]'));
});

test('Markdown escapes injected markup and neutralizes newlines, controls and bidi', () => {
  const findings = [{
    id: 'valid-id', category: 'seo', status: 'fail', severity: 'low',
    message: '<script>alert(1)</script>\n# injected\u202e',
    evidence: '[link](destination) `code`\u001b[31mcolored',
    recommendation: '![image](source) **bold**'
  }];
  const result = renderReport({ ...fixture, findings }, 'markdown');
  assert.doesNotMatch(result, /<script>|\n# injected|\u001b|\u202e|\[link\]\(destination\)|!\[image\]\(source\)/);
  assert.match(result, /&lt;script&gt;/);
  const obj = JSON.parse(renderReport({ ...fixture, findings }, 'json'));
  assert.doesNotMatch(obj.findings[0].message, /\n|\u202e/);
  assert.doesNotMatch(obj.findings[0].evidence, /\u001b|\[31m/);
});

test('invalid or oversized data becomes controlled fallback; invalid formats throw', () => {
  const findings = [{
    id: '<script>', category: 'bad\ncategory', status: 'passed', severity: 'critical',
    message: 'private-long-marker'.repeat(100), evidence: { raw: 'private-object-marker' }, recommendation: 2
  }];
  const obj = JSON.parse(renderReport({ ...fixture, findings }, 'json'));
  assert.equal(obj.findings[0].id, 'unknown-check');
  assert.equal(obj.findings[0].category, 'unknown');
  assert.equal(obj.findings[0].status, 'unverified');
  assert.equal(obj.findings[0].severity, 'info');
  assert.equal(obj.findings[0].message, '[unsupported or oversized text omitted]');
  assert.equal(obj.findings[0].evidence, '[unsupported or oversized text omitted]');
  assert.equal(obj.findings[0].recommendation, '2');
  assert.throws(() => renderReport(fixture, 'html'), /Unsupported report format/);
  assert.throws(() => renderReport({ ...fixture, findings: {} }, 'json'), /array of findings/);
  assert.throws(() => renderReport({ ...fixture, findings: Array(257).fill({}) }, 'json'), /Too many findings/);
});


test('severity gate evaluates only normalized failed observations, inclusively', () => {
  const severity = ['high', 'medium', 'low', 'info'];
  for (const [rank, level] of severity.entries()) {
    for (const [minimum, threshold] of severity.entries()) {
      assert.equal(failsSeverityGate([{ severity: level, status: 'fail' }], threshold), rank <= minimum);
      for (const status of ['pass', 'unverified', 'not_applicable', 'unknown']) {
        assert.equal(failsSeverityGate([{ severity: level, status }], threshold), false);
      }
    }
  }
  assert.equal(failsSeverityGate([], 'info'), false);
  assert.equal(failsSeverityGate([{ status: 'fail', severity: 'unknown' }], 'info'), true);
  assert.equal(failsSeverityGate([{ status: 'fail', severity: 'unknown' }], 'low'), false);
  assert.throws(() => failsSeverityGate([], 'critical'));
});
