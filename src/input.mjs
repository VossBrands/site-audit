import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { Resolver } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { parse, relative, resolve, sep } from 'node:path';

export const MAX_HTML_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_DNS_RESULTS = 64;
const MAX_URL_LENGTH = 4096;
const REQUEST_TIMEOUT_MS = 12_000;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const PUBLIC_HEADERS = new Set([
  'content-type', 'x-robots-tag', 'content-security-policy',
  'strict-transport-security', 'x-content-type-options', 'x-frame-options',
  'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy',
  'cross-origin-resource-policy', 'cross-origin-embedder-policy', 'cache-control',
]);
const RESERVED_SUFFIXES = new Set(['localhost', 'local', 'test', 'invalid', 'example', 'internal', 'onion', 'home', 'lan', 'localdomain', 'intranet', 'corp', 'alt', 'arpa']);

export class AuditInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuditInputError';
  }
}
const fail = (message) => { throw new AuditInputError(message); };

function decodeHtml(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_HTML_BYTES) fail('HTML exceeds the byte limit.');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\u0000')) fail('HTML contains a null character.');
    return text;
  } catch (error) {
    if (error instanceof AuditInputError) throw error;
    fail('HTML must be valid UTF-8.');
  }
}

// Inspect every existing component. The opened descriptor is checked again
// against the path before and after reading; do not follow a final symlink.
async function regularPath(fullPath) {
  const root = parse(fullPath).root;
  const parts = relative(root, fullPath).split(sep).filter(Boolean);
  if (!parts.length) fail('The local input must be a regular file.');
  let current = root;
  let info;
  for (const [index, part] of parts.entries()) {
    current = resolve(current, part);
    info = await lstat(current);
    if (info.isSymbolicLink()) fail('Symbolic links are not supported for local input.');
    if (index < parts.length - 1 && !info.isDirectory()) fail('The local input path is invalid.');
  }
  if (!info.isFile()) fail('The local input must be a regular file.');
  const canonical = await realpath(fullPath);
  const normalize = (path) => process.platform === 'win32' ? path.toLowerCase() : path;
  if (normalize(resolve(canonical)) !== normalize(fullPath)) fail('Linked paths are not supported for local input.');
  return info;
}

const sameFile = (first, second) => first.dev === second.dev && first.ino === second.ino;

// Pure Windows guard, exercised on every host. UNC and device/alternate
// stream namespaces must not cause an implicit OS-level network/device access.
export function assertWindowsLocalPath(file, platform = process.platform) {
  if (platform !== 'win32') return;
  const normalized = file.replaceAll('/', '\\');
  if (normalized.startsWith('\\\\') || normalized.startsWith('\\??\\')) fail('Windows UNC and device paths are not supported.');
  const noDrive = normalized.replace(/^[a-z]:/i, '');
  if (noDrive.includes(':') || noDrive.split('\\').some((part) => /^(?:CONIN\$|CONOUT\$|CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:$|[. ])/i.test(part))) fail('Windows device paths and alternate data streams are not supported.');
}

async function readLocalFile(file) {
  if (typeof file !== 'string' || !file.trim() || file.includes('\0')) fail('A local file path is required.');
  let handle;
  try {
    assertWindowsLocalPath(file);
    const fullPath = resolve(file);
    assertWindowsLocalPath(fullPath);
    const before = await regularPath(fullPath);
    if (before.size > MAX_HTML_BYTES) fail('HTML exceeds the byte limit.');
    // NONBLOCK prevents a path-replacement race from blocking on a FIFO.
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
    handle = await open(fullPath, flags);
    const opened = await handle.stat();
    if (!opened.isFile() || !sameFile(before, opened) || opened.size > MAX_HTML_BYTES) fail('Local input changed or exceeds the byte limit.');
    if (!sameFile(opened, await regularPath(fullPath))) fail('Local input changed while opening.');
    const bytes = Buffer.alloc(MAX_HTML_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_HTML_BYTES) fail('HTML exceeds the byte limit.');
    const after = await handle.stat();
    if (!sameFile(after, await regularPath(fullPath)) || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs || length !== after.size) {
      fail('Local input changed while reading.');
    }
    return decodeHtml(bytes.subarray(0, length));
  } catch (error) {
    if (error instanceof AuditInputError) throw error;
    fail('Could not safely read the local HTML file.');
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function validatedUrl(raw, remote) {
  if (typeof raw !== 'string' || raw.length > MAX_URL_LENGTH || /[\u0000-\u0020\u007f\\]/u.test(raw)) fail('Invalid audit URL.');
  const authority = /^https?:\/\/([^/?#]+)(?:[/?#]|$)/i.exec(raw)?.[1];
  if (!authority || /[^\x21-\x7e]/u.test(authority) || /[@%\[\]]/.test(authority)) fail('URL must use an unambiguous ASCII hostname without credentials or IP literals.');
  let target;
  try { target = new URL(raw); } catch { fail('Invalid audit URL.'); }
  if (remote ? target.protocol !== 'https:' : !['http:', 'https:'].includes(target.protocol)) fail(remote ? 'Remote audits require HTTPS.' : 'Base URL must use HTTP or HTTPS.');
  const labels = target.hostname.split('.');
  const port = target.protocol === 'https:' ? '443' : '80';
  if (target.port || (authority.includes(':') && !authority.endsWith(`:${port}`)) || target.username || target.password) fail('Credentials and nonstandard ports are not supported.');
  if (isIP(target.hostname) || target.hostname.length > 253 || labels.length < 2 || !/^[a-z]{2,63}$/i.test(labels.at(-1)) || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label) || /^xn--/i.test(label))) fail('URL must use an unambiguous ASCII DNS hostname.');
  if (remote && RESERVED_SUFFIXES.has(labels.at(-1).toLowerCase())) fail('Remote host is not a public DNS hostname.');
  target.hash = '';
  return target;
}

export const validateRemoteUrl = (raw) => validatedUrl(raw, true);

function metadataUrl(target) {
  const value = new URL(target.href);
  value.search = '';
  value.hash = '';
  return value.href;
}

function ipv4Number(address) {
  return address.split('.').reduce((value, part) => value * 256 + Number(part), 0);
}

// Conservative global-unicast allowlist: reject the IANA special-purpose
// ranges (including some globally reachable exceptions), multicast/reserved.
const V4_DENY = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 3],
];
function ipv6Number(address) {
  // WHATWG URL canonicalization normalizes embedded IPv4 tails into hex.
  const value = new URL(`https://[${address}]/`).hostname.slice(1, -1);
  const [left, right] = value.split('::');
  const before = left ? left.split(':') : [];
  const after = right ? right.split(':') : [];
  const groups = right === undefined ? before : [...before, ...Array(8 - before.length - after.length).fill('0'), ...after];
  return groups.reduce((sum, group) => (sum << 16n) + BigInt(`0x${group}`), 0n);
}
function inV6(address, network, bits) {
  const shift = BigInt(128 - bits);
  return (address >> shift) === (ipv6Number(network) >> shift);
}
export function isPublicAddress(address) {
  if (typeof address !== 'string' || address.includes('%')) return false;
  if (isIP(address) === 4) {
    const number = ipv4Number(address);
    return !V4_DENY.some(([start, bits]) => Math.floor(number / 2 ** (32 - bits)) === Math.floor(ipv4Number(start) / 2 ** (32 - bits)));
  }
  if (isIP(address) !== 6) return false;
  try {
    const number = ipv6Number(address);
    // Exclude 6to4 and special-purpose allocations, documentation, ULA,
    // NAT64, IPv4 mapping, local and multicast by denying outside 2000::/3.
    return inV6(number, '2000::', 3) && ![
      ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
    ].some(([network, bits]) => inV6(number, network, bits));
  } catch { return false; }
}

async function resolveAddresses(hostname, signal) {
  const resolver = new Resolver({ timeout: 2_000, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) {
    signal.removeEventListener('abort', cancel);
    fail('Remote audit timed out.');
  }
  const query = async (family) => {
    try {
      const names = await (family === 4 ? resolver.resolve4(hostname) : resolver.resolve6(hostname));
      return names.map((address) => ({ address, family }));
    } catch (error) {
      if (error?.code === 'ENODATA') return [];
      fail('Public DNS resolution failed.');
    }
  };
  try {
    const sets = await Promise.all([query(4), query(6)]);
    return sets.flat();
  } finally {
    cancel();
    signal.removeEventListener('abort', cancel);
  }
}

function choosePinnedAddress(answers) {
  if (!Array.isArray(answers) || !answers.length || answers.length > MAX_DNS_RESULTS || answers.some((entry) => !entry || isIP(entry.address) !== entry.family || !isPublicAddress(entry.address))) {
    fail('DNS must resolve exclusively to public addresses.');
  }
  // One connection per request; no fallback or fresh DNS lookup.
  const selected = answers.find((entry) => entry.family === 4) ?? answers[0];
  return Object.freeze({ address: selected.address, family: selected.family });
}

export function pinnedLookup(hostname, pin) {
  return (requested, options, callback) => {
    if (typeof options === 'function') { callback = options; options = {}; }
    if (typeof requested !== 'string' || requested.toLowerCase() !== hostname.toLowerCase()) {
      callback(new AuditInputError('Unexpected connection hostname.'));
      return;
    }
    const family = typeof options === 'number' ? options : options?.family;
    if (family && family !== pin.family) {
      callback(new AuditInputError('Unexpected connection address family.'));
      return;
    }
    if (options?.all) callback(null, [{ address: pin.address, family: pin.family }]);
    else callback(null, pin.address, pin.family);
  };
}

function ensureHtmlHeaders(headers) {
  const type = headers['content-type'];
  if (typeof type !== 'string' || !['text/html', 'application/xhtml+xml'].includes(type.split(';')[0].trim().toLowerCase())) fail('Remote response is not HTML.');
  for (const part of type.split(';').slice(1)) {
    const match = /^\s*charset\s*=\s*(.*?)\s*$/i.exec(part);
    if (match && !/^(?:utf-8|"utf-8")$/i.test(match[1])) fail('Only UTF-8 HTML is supported.');
  }
  const encoding = headers['content-encoding'];
  if (encoding !== undefined && (typeof encoding !== 'string' || encoding.trim().toLowerCase() !== 'identity')) fail('Compressed remote responses are not supported.');
  const length = headers['content-length'];
  if (length !== undefined && (typeof length !== 'string' || !/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)) || Number(length) > MAX_HTML_BYTES)) fail('HTML exceeds the byte limit.');
}

function sameAddress(actual, pin) {
  if (typeof actual !== 'string' || isIP(actual) !== pin.family) return false;
  try { return pin.family === 4 ? ipv4Number(actual) === ipv4Number(pin.address) : ipv6Number(actual) === ipv6Number(pin.address); } catch { return false; }
}

// Injectable transport constructor permits deterministic socket-free tests.
export function requestHttps(target, pin, signal, request = httpsRequest) {
  return new Promise((resolveResponse, rejectResponse) => {
    let req;
    let response;
    let done = false;
    function reject(error) {
      if (done) return;
      done = true;
      rejectResponse(error instanceof AuditInputError ? error : new AuditInputError('Remote HTTPS request failed.'));
      response?.destroy();
      req?.destroy();
    }
    function finish(value) {
      if (done) return;
      done = true;
      resolveResponse(value);
    }
    try {
      if (!(target instanceof URL)) fail('Invalid audit URL.');
      // Revalidate and snapshot inputs even for direct test-helper calls.
      target = validateRemoteUrl(target.href);
      pin = choosePinnedAddress([pin]);
      if (signal.aborted) fail('Remote audit timed out.');
      req = request(target, {
        method: 'GET', agent: false, family: pin.family, autoSelectFamily: false,
        lookup: pinnedLookup(target.hostname, pin), servername: target.hostname,
        rejectUnauthorized: true, signal, maxHeaderSize: 16_384,
        headers: { accept: 'text/html, application/xhtml+xml', 'accept-encoding': 'identity', 'user-agent': 'VossSiteAudit/0.1 (single-page audit)' },
      }, (incoming) => {
        response = incoming;
        response.on('error', reject);
        response.on('aborted', () => reject(new AuditInputError('Remote response ended prematurely.')));
        try {
          const status = incoming.statusCode;
          const headers = { ...incoming.headers };
          // Node's ordinary headers may coalesce repeated X-Robots-Tag values;
          // preserve separate field boundaries when the transport exposes them.
          if (Array.isArray(incoming.headersDistinct?.['x-robots-tag'])) headers['x-robots-tag'] = [...incoming.headersDistinct['x-robots-tag']];
          if (!Number.isInteger(status) || status < 200 || status > 599) fail('Invalid remote HTTP status.');
          for (const name of ['content-type', 'content-encoding', 'content-length', 'location']) {
            const values = incoming.headersDistinct?.[name];
            if (values && values.length !== 1) fail('Ambiguous remote response header.');
          }
          if (REDIRECT_CODES.has(status)) {
            finish({ status, headers, body: Buffer.alloc(0) });
            incoming.destroy();
            return;
          }
          ensureHtmlHeaders(headers);
          const chunks = [];
          let length = 0;
          incoming.on('data', (chunk) => {
            length += chunk.length;
            if (length > MAX_HTML_BYTES) { reject(new AuditInputError('HTML exceeds the byte limit.')); return; }
            chunks.push(chunk);
          });
          incoming.on('end', () => {
            if (incoming.complete === false) { reject(new AuditInputError('Remote response ended prematurely.')); return; }
            finish({ status, headers, body: Buffer.concat(chunks, length) });
          });
        } catch (error) { reject(error); }
      });
      req.on('error', reject);
      req.on('socket', (socket) => {
        socket.once('secureConnect', () => {
          if (!sameAddress(socket.remoteAddress, pin)) reject(new AuditInputError('Connection address did not match vetted DNS.'));
        });
      });
      req.end();
    } catch (error) { reject(error); }
  });
}

function abortable(promise, signal) {
  return new Promise((resolveValue, rejectValue) => {
    const cleanup = () => signal.removeEventListener('abort', aborted);
    const aborted = () => { cleanup(); rejectValue(new AuditInputError('Remote audit timed out.')); };
    signal.addEventListener('abort', aborted, { once: true });
    // Always attach a rejection handler, even if the deadline already elapsed.
    Promise.resolve(promise).then((value) => { cleanup(); resolveValue(value); }, (error) => { cleanup(); rejectValue(error); });
    if (signal.aborted) aborted();
  });
}

function reportHeaders(headers) {
  const allowed = {};
  const unavailable = new Set();
  const sanitize = (text) => typeof text === 'string' && text.length <= 16_384 && !/[\u0000-\u0008\u000a-\u001f\u007f]/u.test(text) ? text.replace(/\t/g, ' ') : null;
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (!PUBLIC_HEADERS.has(key)) continue;
    if (Object.hasOwn(allowed, key) || unavailable.has(key)) {
      delete allowed[key];
      unavailable.add(key);
      continue;
    }
    let normalized;
    if (Array.isArray(value)) {
      const fields = value.map(sanitize);
      if (fields.length && fields.every((field) => field !== null) && fields.reduce((sum, field) => sum + field.length + 2, 0) <= 16_384) {
        normalized = key === 'x-robots-tag' ? fields : fields.join(', ');
      }
    } else normalized = sanitize(value);
    if (normalized === null || normalized === undefined) unavailable.add(key);
    else allowed[key] = normalized;
  }
  return { headers: allowed, headerUnavailable: [...unavailable].sort() };
}

/** Read one explicitly selected HTML document. The optional second argument
 * exists for socket-free, synthetic dependency injection in tests only. */
export async function readAuditInput({ file, url, baseUrl } = {}, dependencies = {}) {
  if ((file !== undefined) === (url !== undefined)) fail('Choose exactly one local file or remote URL.');
  if (file !== undefined) {
    const context = baseUrl === undefined ? null : validatedUrl(baseUrl, false);
    const html = await readLocalFile(file);
    return {
      html, url: context ? metadataUrl(context) : null, urlHadQuery: Boolean(context?.search), headers: {}, headerUnavailable: [], status: null, mode: 'file',
      limitations: ['Local HTML only; HTTP status and response headers were not observed. The tool made no HTTP or DNS request; OS-mounted storage may use a network.', ...(context ? ['Base URL is supplied metadata only. Query and fragment are omitted from reported URL.'] : [])],
    };
  }
  if (baseUrl !== undefined) fail('Base URL is supported only for local input.');
  let target = validateRemoteUrl(url);
  const allowedOrigin = target.origin;
  const seen = new Set();
  const controller = new AbortController();
  // A test may shorten the deadline; an injected option cannot extend it.
  const deadline = Number.isSafeInteger(dependencies.timeoutMs) && dependencies.timeoutMs > 0 ? Math.min(REQUEST_TIMEOUT_MS, dependencies.timeoutMs) : REQUEST_TIMEOUT_MS;
  const timeout = setTimeout(() => controller.abort(), deadline);
  const resolveDns = dependencies.resolveAddresses ?? resolveAddresses;
  const transport = dependencies.requestHttps ?? requestHttps;
  try {
    for (let redirects = 0; ; redirects += 1) {
      if (controller.signal.aborted) fail('Remote audit timed out.');
      if (seen.has(target.href)) fail('Remote redirect loop detected.');
      seen.add(target.href);
      const answers = await abortable(resolveDns(target.hostname, controller.signal), controller.signal);
      const pinned = choosePinnedAddress(answers);
      const result = await abortable(transport(target, pinned, controller.signal), controller.signal);
      if (!result || !Number.isInteger(result.status) || result.status < 200 || result.status > 599 || !result.headers || typeof result.headers !== 'object') fail('Invalid remote response.');
      if (REDIRECT_CODES.has(result.status)) {
        if (redirects >= MAX_REDIRECTS) fail('Remote redirect limit exceeded.');
        const location = result.headers.location;
        if (typeof location !== 'string' || !location || location.length > MAX_URL_LENGTH || /[\u0000-\u0020\u007f\\]/u.test(location)) fail('Invalid redirect location.');
        // Do not normalize raw absolute/authority URLs before validating them;
        // that could hide encoded or ambiguous hostname representations.
        let next;
        if (/^[a-z][a-z0-9+.-]*:/i.test(location)) next = validateRemoteUrl(location);
        else if (location.startsWith('//')) next = validateRemoteUrl(`https:${location}`);
        else next = validateRemoteUrl(new URL(location, target).href);
        if (next.origin !== allowedOrigin) fail('Cross-origin redirects are not supported.');
        target = next;
        continue;
      }
      ensureHtmlHeaders(result.headers);
      return {
        html: decodeHtml(result.body), url: metadataUrl(target), urlHadQuery: Boolean(target.search), ...reportHeaders(result.headers),
        status: result.status, mode: 'url',
        limitations: ['One public HTTPS HTML document; unauthenticated GET only, no browser rendering or resource retrieval.', 'Same-origin HTTPS redirects only; reported URL omits query and fragment. Other response headers were not retained.', 'Selected malformed or oversized header values are labeled unavailable. X-Robots-Tag field boundaries are preserved when available; a coalesced string may be ambiguous.'],
      };
    }
  } catch (error) {
    if (controller.signal.aborted) fail('Remote audit timed out.');
    if (error instanceof AuditInputError) throw error;
    fail('Could not safely retrieve remote HTML.');
  } finally { clearTimeout(timeout); }
}
