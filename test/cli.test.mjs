import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = name => resolve(root, 'fixtures', name);
function cli(...args) {
  const result = spawnSync(process.execPath, [resolve(root,'src/cli.mjs'), ...args], {
    cwd: root, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
  });
  assert.ifError(result.error);
  return result;
}
const parseOutput = result => {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.ok(Array.isArray(report.findings));
  assert.ok(report.findings.length >= 8);
  for (const finding of report.findings) {
    assert.ok(['pass','fail','not_applicable','unverified'].includes(finding.status));
    assert.ok(['info','low','medium','high'].includes(finding.severity));
    assert.equal(typeof finding.id,'string');
  }
  return report;
};

test('CLI audits a complete owned local fixture with structured results, deterministically', () => {
  const args=['--file',fixture('healthy.html'),'--base-url','https://studio.example/pricing','--format','json'];
  const first=cli(...args);const report=parseOutput(first);
  assert.equal(first.stdout,cli(...args).stdout);
  assert.ok(report.findings.some(f => f.status==='pass'));
  assert.ok(report.findings.some(f => f.status==='unverified'), 'static audit must acknowledge unverified signals');
});

test('CLI audits broken local HTML without executing scripts or echoing source secrets', () => {
  const result=cli('--file',fixture('needs-review.html'),'--base-url','https://studio.example/private?token=DO_NOT_REPORT','--format','json');
  const report=parseOutput(result);
  assert.ok(report.findings.some(f=>f.status==='fail'));
  assert.doesNotMatch(result.stdout,/SYNTHETIC_PRIVATE_SENTINEL_123|THIS_SCRIPT_MUST_NOT_EXECUTE|DO_NOT_REPORT|needs-review\.html/);
  assert.doesNotMatch(result.stdout,/<script\b/i);
});

test('CLI Markdown report is readable and does not expose raw source or private input path', () => {
  const r=cli('--file',fixture('needs-review.html'),'--format','markdown');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/audit|finding/i);
  assert.doesNotMatch(r.stdout,/SYNTHETIC_PRIVATE_SENTINEL_123|THIS_SCRIPT_MUST_NOT_EXECUTE|needs-review\.html/);
});

test('usage and invalid input errors fail closed and omit private file path', () => {
  for(const args of [[],['--format','xml','--file',fixture('healthy.html')],['--file',fixture('missing-private-file-secret.html')],['--file',fixture('healthy.html'),'--url','https://example.test']]){
    const r=cli(...args);assert.equal(r.status,2,r.stderr);assert.doesNotMatch(r.stderr,/missing-private-file-secret\.html/);
  }
});

test('private or non-HTTPS URL input is rejected before a real fetch', () => {
  for(const url of ['https://127.0.0.1/','http://example.test/','https://user:secret@example.test/']){
    const r=cli('--url',url,'--format','json');assert.equal(r.status,2,r.stderr);assert.doesNotMatch(r.stderr,/user:secret/);
  }
});

test('invalid UTF-8 or oversized source is rejected without executing it', () => {
  const dir=mkdtempSync(resolve(tmpdir(),'voss-site-audit-cli-'));
  try {
    const p=resolve(dir,'bad.html');writeFileSync(p,Buffer.from([0xff,0xfe,0x01]));assert.equal(cli('--file',p).status,2);
    writeFileSync(p,Buffer.alloc(1024*1024+1,'a'));assert.equal(cli('--file',p).status,2);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});


test('CLI optional severity gate preserves complete JSON and Markdown reports', () => {
  for (const format of ['json', 'markdown']) {
    const args = ['--file', fixture('needs-review.html'), '--base-url',
      'https://studio.example/private', '--format', format];
    const baseline = cli(...args);
    assert.equal(baseline.status, 0, baseline.stderr);
    for (const [threshold, status] of [['info', 1], ['low', 1], ['medium', 1], ['high', 0]]) {
      const gated = cli(...args, '--fail-on', threshold);
      assert.equal(gated.status, status, gated.stderr);
      assert.equal(gated.stderr, '');
      assert.equal(gated.stdout, baseline.stdout);
    }
  }
});

test('CLI gate excludes unverified, not applicable, and passed observations', () => {
  const args = ['--file', fixture('healthy.html'), '--base-url',
    'https://studio.example/pricing', '--format', 'json'];
  const baseline = cli(...args);
  const report = parseOutput(baseline);
  assert.equal(report.summary.fail, 0);
  assert.ok(report.summary.unverified > 0);
  for (const threshold of ['info', 'low', 'medium', 'high']) {
    const gated = cli(...args, '--fail-on', threshold);
    assert.equal(gated.status, 0, gated.stderr);
    assert.equal(gated.stderr, '');
    assert.equal(gated.stdout, baseline.stdout);
  }
});

test('CLI low-only fixture triggers low but not medium or high', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'voss-site-audit-gate-'));
  try {
    const p = resolve(dir, 'low-only.html');
    const html = readFileSync(fixture('healthy.html'), 'utf8')
      .replace(/<meta name="viewport"[^>]*>/, '');
    writeFileSync(p, html);
    const args = ['--file', p, '--base-url', 'https://studio.example/pricing', '--format', 'json'];
    const baseline = cli(...args);
    const report = parseOutput(baseline);
    const failed = report.findings.filter(f => f.status === 'fail');
    assert.ok(failed.length > 0);
    assert.ok(failed.every(f => f.severity === 'low'));
    for (const [threshold, status] of [['info', 1], ['low', 1], ['medium', 0], ['high', 0]]) {
      const gated = cli(...args, '--fail-on', threshold);
      assert.equal(gated.status, status, gated.stderr);
      assert.equal(gated.stdout, baseline.stdout);
      assert.equal(gated.stderr, '');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI rejects invalid, duplicate or missing gate values and preserves error precedence', () => {
  const args = ['--file', fixture('healthy.html')];
  for (const extra of [
    ['--fail-on', 'critical-SYNTHETIC_PRIVATE_SENTINEL'],
    ['--fail-on', 'MEDIUM'],
    ['--fail-on'],
    ['--fail-on', 'low', '--fail-on', 'high'],
  ]) {
    const invalid = cli(...args, ...extra);
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, '');
    assert.doesNotMatch(invalid.stderr, /SYNTHETIC_PRIVATE_SENTINEL/);
  }
  for (const input of [
    ['--file', fixture('missing-private-file-secret.html')],
    ['--url', 'https://127.0.0.1/'],
  ]) {
    const invalid = cli(...input, '--fail-on', 'info', '--format', 'json');
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, '');
    assert.doesNotMatch(invalid.stderr, /missing-private-file-secret|127\.0\.0\.1/);
  }
});
