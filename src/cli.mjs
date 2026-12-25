#!/usr/bin/env node
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const HELP = `Voss Site Audit — static website readiness auditor

Usage:
  node src/cli.mjs --file <html> [--base-url <https-url>] [--format json|markdown] [--fail-on info|low|medium|high]
  node src/cli.mjs --url <public-https-url> [--format json|markdown] [--fail-on info|low|medium|high]
  node src/cli.mjs --help

Options:
  --file       Audit one existing local HTML document without HTTP/DNS requests.
  --base-url   Optional HTTPS base for interpreting relative URLs in a local file.
  --url        Explicitly request a bounded single-page public HTTPS audit.
  --format     Output format: markdown (default) or json.
  --fail-on    Optional CI gate: fail at the selected severity or higher.
  --help       Print this help text.

Only use URLs you are authorized to inspect. This is a static, non-rendering
audit; it does not check live search indexing, AI citations, or certify
accessibility/security. Exit 0 means the audit completed and any selected gate
was not triggered. Exit 1 means the report was completed with at least one
failed check at or above the selected severity. Unverified checks do not
trigger the gate. Exit 2 means invalid arguments or an audit processing error.
`;

const MAX_REPORT_BYTES = 2 * 1024 * 1024;
const KNOWN_VALUES = new Set(['--file', '--url', '--base-url', '--format', '--fail-on']);

class UsageError extends Error {}

function validateHttps(raw) {
  // Do not include the raw value in diagnostics. Input and transport
  // modules enforce additional resource and network safety restrictions.
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UsageError('Expected an absolute HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new UsageError('Expected an HTTPS URL without credentials.');
  }
}

/** Parse CLI options without reading files or opening network connections. */
export function parseArgs(argv = []) {
  if (!Array.isArray(argv) || argv.some(arg => typeof arg !== 'string')) {
    throw new UsageError('Invalid argument list.');
  }
  if (argv.length === 1 && argv[0] === '--help') return { help: true };
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (!KNOWN_VALUES.has(flag)) throw new UsageError('Unknown or misplaced option.');
    if (values.has(flag)) throw new UsageError('Each option may be supplied only once.');
    const value = argv[index + 1];
    if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
      throw new UsageError('An option is missing its value.');
    }
    if (value.length > 8192 || value.includes('\0')) throw new UsageError('Invalid option value.');
    values.set(flag, value);
    index += 1;
  }

  const file = values.get('--file');
  const url = values.get('--url');
  const baseUrl = values.get('--base-url');
  const format = values.get('--format') ?? 'markdown';
  const failOn = values.get('--fail-on');
  if (Boolean(file) === Boolean(url)) {
    throw new UsageError('Choose exactly one of --file or --url.');
  }
  if (url && baseUrl) throw new UsageError('--base-url applies only to local files.');
  if (url) validateHttps(url);
  if (baseUrl) validateHttps(baseUrl);
  if (!['json', 'markdown'].includes(format)) {
    throw new UsageError('--format must be json or markdown.');
  }
  if (failOn !== undefined && !['info', 'low', 'medium', 'high'].includes(failOn)) {
    throw new UsageError('--fail-on must be info, low, medium or high.');
  }
  return { file, url, baseUrl, format, failOn, help: false };
}

/**
 * Audit one input and deliver a report. Stderr deliberately avoids exception
 * messages, URLs, and file paths because they can contain secrets.
 */
export async function main(argv = process.argv.slice(2), io = {
  stdout: process.stdout,
  stderr: process.stderr
}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const message = error instanceof UsageError ? error.message : 'Invalid arguments.';
    io.stderr.write(`Voss Site Audit: ${message} Use --help.\n`);
    return 2;
  }
  if (options.help) {
    io.stdout.write(HELP);
    return 0;
  }

  try {
    const [
      { readAuditInput },
      { parseHtml },
      { checkSearch },
      { checkQuality },
      { renderReport, failsSeverityGate }
    ] = await Promise.all([
      import('./input.mjs'),
      import('./html.mjs'),
      import('./search.mjs'),
      import('./quality.mjs'),
      import('./report.mjs')
    ]);

    const { file, url, baseUrl, format, failOn } = options;
    const input = await readAuditInput({ file, url, baseUrl });
    const parsed = await parseHtml(input.html);
    const findings = [
      ...await checkSearch({ input, parsed }),
      ...await checkQuality({ input, parsed })
    ];
    const output = await renderReport({ input, parsed, findings }, format);
    if (typeof output !== 'string' || output.length === 0 ||
        Buffer.byteLength(output, 'utf8') > MAX_REPORT_BYTES) {
      throw new Error('Invalid report.');
    }
    const gateFailed = failOn !== undefined && failsSeverityGate(findings, failOn);
    io.stdout.write(output.endsWith('\n') ? output : `${output}\n`);
    return gateFailed ? 1 : 0;
  } catch {
    io.stderr.write('Voss Site Audit: audit could not complete. Check input type, HTML size, URL safety policy, network availability, or runtime compatibility. No report generated.\n');
    return 2;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main();
}
