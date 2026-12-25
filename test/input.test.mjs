import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertWindowsLocalPath, isPublicAddress, MAX_HTML_BYTES, pinnedLookup, readAuditInput,
  requestHttps, validateRemoteUrl,
} from '../src/input.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'voss-audit-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const publicIp = Object.freeze({ address: '93.184.216.34', family: 4 });
const v6Public = Object.freeze({ address: '2606:4700:4700::1111', family: 6 });
const page = (options = {}) => ({ status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' }, body: Buffer.from('<html><title>Synthetic</title></html>'), ...options });
const remote = 'https://public-audit.com/guide?fixture=private';
function fakeDependencies(pages = [page()], answers = [[publicIp]]) {
  const seen = { dns: [], requests: [] };
  return {
    seen,
    dependencies: {
      async resolveAddresses(host) {
        seen.dns.push(host);
        return answers[Math.min(seen.dns.length - 1, answers.length - 1)];
      },
      async requestHttps(target, pin) {
        seen.requests.push({ url: target.href, pin });
        const value = pages[Math.min(seen.requests.length - 1, pages.length - 1)];
        if (value instanceof Error) throw value;
        return value;
      },
    },
  };
}

test('file is bounded UTF-8, metadata only, no network even with base URL', async (t) => {
  const file = join(await fixture(t), 'fixture.html');
  await writeFile(file, '<!doctype html><title>Olá</title>');
  const never = () => { throw new Error('network was called'); };
  const result = await readAuditInput({ file, baseUrl: 'https://audit.example/guide?token=synthetic#part' }, { resolveAddresses: never, requestHttps: never });
  assert.equal(result.mode, 'file');
  assert.equal(result.url, 'https://audit.example/guide');
  assert.equal(result.status, null);
  assert.equal(result.urlHadQuery, true);
  assert.deepEqual(result.headerUnavailable, []);
  assert.deepEqual(result.headers, {});
  assert.equal(result.html, '<!doctype html><title>Olá</title>');
  assert.match(result.limitations.join(' '), /no HTTP or DNS request/i);
  const noContext = await readAuditInput({ file });
  assert.equal(noContext.url, null);
  assert.equal(noContext.urlHadQuery, false);
});

test('invalid argument combinations and base URL fail closed', async () => {
  for (const options of [{}, { file: 'x', url: remote }, { url: remote, baseUrl: 'https://audit.example/' }, { file: 'x', baseUrl: 'file:///tmp/x' }, { file: 'x', baseUrl: 'https://user:secret@audit.example/' }, { file: '' }]) {
    await assert.rejects(readAuditInput(options), { name: 'AuditInputError' });
  }
});

test('rejects oversized, binary/non-UTF8, null bytes and nonregular local inputs', async (t) => {
  const directory = await fixture(t);
  const file = join(directory, 'large.html');
  await writeFile(file, Buffer.alloc(MAX_HTML_BYTES, 0x20));
  assert.equal((await readAuditInput({ file })).html.length, MAX_HTML_BYTES);
  await writeFile(file, Buffer.alloc(MAX_HTML_BYTES + 1, 0x20));
  await assert.rejects(readAuditInput({ file }), /byte limit/i);
  await writeFile(file, Buffer.from([0xc3, 0x28]));
  await assert.rejects(readAuditInput({ file }), /UTF-8/i);
  await writeFile(file, Buffer.from([0x00]));
  await assert.rejects(readAuditInput({ file }), /null/i);
  await assert.rejects(readAuditInput({ file: directory }), /regular file/i);
  await assert.rejects(readAuditInput({ file: join(directory, 'missing.html') }), /safely read/i);
});

test('rejects local symlinks, including an ancestor symlink', async (t) => {
  const directory = await fixture(t);
  const realDirectory = join(directory, 'real');
  await mkdir(realDirectory);
  const file = join(realDirectory, 'fixture.html');
  await writeFile(file, '<title>Fixture</title>');
  const link = join(directory, 'linked.html');
  const linkedDirectory = join(directory, 'linked');
  try {
    await symlink(file, link, 'file');
    await symlink(realDirectory, linkedDirectory, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP'].includes(error.code)) { t.skip('Symbolic links unavailable on this host.'); return; }
    throw error;
  }
  await assert.rejects(readAuditInput({ file: link }), /symbolic|linked/i);
  await assert.rejects(readAuditInput({ file: join(linkedDirectory, 'fixture.html') }), /symbolic|linked/i);
});

test('Windows network/device/alternate-stream paths are rejected lexically before filesystem access', () => {
  for (const path of [String.raw`\\server\share\fixture.html`, '//server/share/fixture.html', String.raw`\\?\C:\tmp\fixture.html`, String.raw`\\.\NUL`, String.raw`\??\C:\fixture.html`, String.raw`C:\tmp\fixture.html:hidden`, String.raw`C:\tmp\NUL.html`, String.raw`C:\tmp\COM1`, 'AUX', 'CONOUT$']) {
    assert.throws(() => assertWindowsLocalPath(path, 'win32'), { name: 'AuditInputError' });
  }
  for (const path of [String.raw`C:\tmp\fixture.html`, 'C:/tmp/fixture.html', '../fixture.html']) assert.doesNotThrow(() => assertWindowsLocalPath(path, 'win32'));
});

test('only explicit unambiguous public HTTPS DNS targets enter DNS stage', async () => {
  const invalid = [
    'http://public-audit.com/', 'https://localhost/', 'https://service.local/',
    'https://synthetic.test/', 'https://service.internal/', 'https://127.0.0.1/',
    'https://0177.0.0.1/', 'https://2130706433/', 'https://[::1]/',
    'https://[2606:4700::1111]/', 'https://93.184.216.34/', 'https://%70ublic-audit.com/',
    'https://public-audit.com.:443/', 'https://public-audit.com:444/',
    'https://user:fixture@public-audit.com/', 'https://public-audit.com\\@127.0.0.1/',
    'https://bücher.com/', 'https://xn--bcher-kva.com/', 'https://public-audit.com/\n',
  ];
  for (const value of invalid) {
    const { dependencies, seen } = fakeDependencies();
    await assert.rejects(readAuditInput({ url: value }, dependencies), { name: 'AuditInputError' });
    assert.equal(seen.dns.length, 0, value);
    assert.equal(seen.requests.length, 0, value);
  }
  assert.equal(validateRemoteUrl('HTTPS://public-audit.com:443/path#anchor').href, 'https://public-audit.com/path');
});

test('public-IP classification rejects conservative special-use address ranges', () => {
  const invalid = ['0.1.2.3', '10.10.10.10', '100.64.0.1', '100.127.255.255', '127.2.3.4', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1', '198.18.0.1', '198.19.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1', '255.255.255.255', '::', '::1', '::ffff:127.0.0.1', '::ffff:93.184.216.34', '::93.184.216.34', '64:ff9b::7f00:1', 'fc00::1', 'fe80::1', 'fe80::1%eth0', 'ff02::1', '2001:db8::1', '2001::1', '2002:7f00:1::1', '3fff::1', 'invalid', '127.1'];
  for (const address of invalid) assert.equal(isPublicAddress(address), false, address);
  for (const address of ['93.184.216.34', '8.8.8.8', '100.128.0.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450::1']) assert.equal(isPublicAddress(address), true, address);
});

test('any unsafe/invalid DNS answer blocks all transport, including mixed records', async () => {
  const invalidSets = [
    [], [{ address: '127.0.0.1', family: 4 }], [{ address: 'fe80::1', family: 6 }],
    [publicIp, { address: '10.1.2.3', family: 4 }], [publicIp, { address: '::ffff:7f00:1', family: 6 }],
    [{ address: publicIp.address, family: 6 }], [null], Array.from({ length: 65 }, () => publicIp),
  ];
  for (const answers of invalidSets) {
    const { dependencies, seen } = fakeDependencies([page()], [answers]);
    await assert.rejects(readAuditInput({ url: remote }, dependencies), /DNS/i);
    assert.equal(seen.requests.length, 0);
  }
});

test('vetted public IP is passed to transport; output URL and headers are minimized', async () => {
  const { dependencies, seen } = fakeDependencies([page({ headers: {
    'content-type': 'text/html; charset=utf-8', 'x-robots-tag': ['noindex', 'nofollow'],
    'set-cookie': 'fixture=secret', 'www-authenticate': 'fixture', 'x-custom-private': 'fixture',
    'content-security-policy': 'x'.repeat(16_385), 'strict-transport-security': 'bad\rvalue',
  } })], [[v6Public, publicIp]]);
  const result = await readAuditInput({ url: remote }, dependencies);
  assert.equal(result.mode, 'url');
  assert.equal(result.status, 200);
  assert.equal(result.url, 'https://public-audit.com/guide');
  assert.equal(result.urlHadQuery, true);
  assert.deepEqual(result.headerUnavailable, ['content-security-policy', 'strict-transport-security']);
  assert.deepEqual(result.headers, { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': ['noindex', 'nofollow'] });
  assert.deepEqual(seen.dns, ['public-audit.com']);
  assert.equal(seen.requests[0].url, remote);
  assert.deepEqual(seen.requests[0].pin, publicIp);
  const ipv6 = fakeDependencies([page()], [[v6Public]]);
  await readAuditInput({ url: remote }, ipv6.dependencies);
  assert.deepEqual(ipv6.seen.requests[0].pin, v6Public);
});

test('same-origin redirects are validated anew; cross-origin, downgrade and rebinding fail', async () => {
  const redirect = (location) => page({ status: 302, headers: { location } });
  const safe = fakeDependencies([redirect('/next?x=fixture'), page()], [[publicIp], [v6Public]]);
  const result = await readAuditInput({ url: remote }, safe.dependencies);
  assert.equal(result.url, 'https://public-audit.com/next');
  assert.equal(result.urlHadQuery, true);
  assert.deepEqual(safe.seen.dns, ['public-audit.com', 'public-audit.com']);
  assert.deepEqual(safe.seen.requests[1].pin, v6Public);
  const rebind = fakeDependencies([redirect('/next'), page()], [[publicIp], [{ address: '127.0.0.1', family: 4 }]]);
  await assert.rejects(readAuditInput({ url: remote }, rebind.dependencies), /DNS must resolve/i);
  assert.equal(rebind.seen.requests.length, 1);
  for (const location of ['https://other-public.com/', 'http://public-audit.com/', 'https://127.0.0.1/', '//user:secret@public-audit.com/', '//%70ublic-audit.com/', '/a\\b', '/space here']) {
    const trial = fakeDependencies([redirect(location), page()]);
    await assert.rejects(readAuditInput({ url: remote }, trial.dependencies), { name: 'AuditInputError' });
    assert.equal(trial.seen.requests.length, 1, location);
    assert.equal(trial.seen.dns.length, 1, location);
  }
});

test('remote redirect loop and redirect count are bounded', async () => {
  const redirect = (location) => page({ status: 302, headers: { location } });
  const loop = fakeDependencies([redirect(remote)]);
  await assert.rejects(readAuditInput({ url: remote }, loop.dependencies), /loop/i);
  assert.equal(loop.seen.requests.length, 1);
  const many = fakeDependencies([redirect('/a'), redirect('/b'), redirect('/c'), redirect('/d')]);
  await assert.rejects(readAuditInput({ url: remote }, many.dependencies), /redirect limit/i);
  assert.equal(many.seen.requests.length, 4);
});

test('remote body requires bounded uncompressed HTML and strict UTF-8; errors omit target details', async () => {
  const variants = [
    page({ headers: { 'content-type': 'application/json' } }),
    page({ headers: { 'content-type': 'text/html; charset=latin1' } }),
    page({ headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' } }),
    page({ headers: { 'content-type': 'text/html', 'content-length': String(MAX_HTML_BYTES + 1) } }),
    page({ body: Buffer.alloc(MAX_HTML_BYTES + 1) }),
    page({ body: Buffer.from([0xc3, 0x28]) }),
    page({ status: 101 }),
    new Error('synthetic network error https://user:private@public-audit.com/?token=secret'),
  ];
  for (const value of variants) {
    const { dependencies } = fakeDependencies([value]);
    await assert.rejects(readAuditInput({ url: remote }, dependencies), (error) => error.name === 'AuditInputError' && !/public-audit\.com|token=|secret|private/.test(error.message));
  }
  const errorPage = fakeDependencies([page({ status: 404 })]);
  assert.equal((await readAuditInput({ url: remote }, errorPage.dependencies)).status, 404);
});

test('one deadline aborts a pending synthetic DNS or transport operation', async () => {
  for (const stage of ['dns', 'request']) {
    let observedSignal;
    const pending = (_target, second, third) => {
      observedSignal = stage === 'dns' ? second : third;
      return new Promise((_resolve, reject) => observedSignal.addEventListener('abort', () => reject(new Error('fixture cancelled')), { once: true }));
    };
    const dependencies = { timeoutMs: 20, resolveAddresses: stage === 'dns' ? pending : async () => [publicIp], requestHttps: stage === 'request' ? pending : async () => { throw new Error('transport should not be called'); } };
    await assert.rejects(readAuditInput({ url: remote }, dependencies), /timed out/i);
    assert.equal(observedSignal?.aborted, true);
  }
});

test('pinned lookup supports Node lookup callback shapes, never resolves a second host', async () => {
  const lookup = pinnedLookup('public-audit.com', publicIp);
  const invoke = (...args) => new Promise((resolve, reject) => lookup(...args, (error, ...value) => error ? reject(error) : resolve(value)));
  assert.deepEqual(await invoke('public-audit.com', { family: 4 }), [publicIp.address, 4]);
  assert.deepEqual(await invoke('public-audit.com', { family: 4, all: true }), [[publicIp]]);
  assert.deepEqual(await invoke('public-audit.com'), [publicIp.address, 4]);
  await assert.rejects(invoke('other-public.com', {}), /hostname/i);
  await assert.rejects(invoke('public-audit.com', { family: 6 }), /address family/i);
});

// Use a fake request/response event flow. No real socket or DNS is created.
function fakeRequest({ statusCode = 200, headers = { 'content-type': 'text/html' }, chunks = [Buffer.from('<title>Stub</title>')], remoteAddress = publicIp.address, incomplete = false, distinct, assertOptions } = {}) {
  const result = { destroyed: false, responseDestroyed: false };
  return {
    result,
    request(target, options, callback) {
      assertOptions?.(target, options);
      const req = new EventEmitter();
      const incoming = new EventEmitter();
      const socket = new EventEmitter();
      incoming.statusCode = statusCode;
      incoming.headers = headers;
      incoming.headersDistinct = distinct;
      incoming.complete = !incomplete;
      socket.remoteAddress = remoteAddress;
      req.destroy = () => { result.destroyed = true; };
      incoming.destroy = () => { result.responseDestroyed = true; };
      req.end = () => queueMicrotask(() => {
        req.emit('socket', socket);
        socket.emit('secureConnect');
        if (result.destroyed) return;
        callback(incoming);
        for (const chunk of chunks) {
          if (result.destroyed || result.responseDestroyed) return;
          incoming.emit('data', chunk);
        }
        if (!result.destroyed && !result.responseDestroyed) incoming.emit('end');
      });
      return req;
    },
  };
}

test('HTTPS request pins lookup, verifies TLS, uses no cookies/auth/proxy agent or compression', async () => {
  const mock = fakeRequest({ assertOptions(target, options) {
    assert.equal(target.hostname, 'public-audit.com');
    assert.equal(options.method, 'GET');
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.servername, target.hostname);
    assert.equal(options.agent, false);
    assert.equal(options.family, publicIp.family);
    assert.equal(options.autoSelectFamily, false);
    assert.equal(options.headers['accept-encoding'], 'identity');
    assert.equal(options.headers.cookie, undefined);
    assert.equal(options.headers.authorization, undefined);
    options.lookup(target.hostname, { family: 4 }, (error, address, family) => {
      assert.ifError(error); assert.equal(address, publicIp.address); assert.equal(family, publicIp.family);
    });
  } });
  const response = await requestHttps(validateRemoteUrl(remote), publicIp, new AbortController().signal, mock.request);
  assert.equal(response.body.toString(), '<title>Stub</title>');
  assert.equal(response.status, 200);
});

test('direct HTTPS helper rejects unsafe target or pin before constructing transport', async () => {
  const cases = [
    [new URL('http://public-audit.com/'), publicIp],
    [new URL('https://127.0.0.1/'), publicIp],
    [new URL('https://service.local/'), publicIp],
    [new URL('https://user:secret@public-audit.com/'), publicIp],
    [validateRemoteUrl(remote), { address: '127.0.0.1', family: 4 }],
    [validateRemoteUrl(remote), { address: '::1', family: 6 }],
    [validateRemoteUrl(remote), { address: publicIp.address, family: 6 }],
    [validateRemoteUrl(remote), null],
  ];
  let requests = 0;
  const transport = () => { requests += 1; throw new Error('unexpected transport'); };
  for (const [target, pin] of cases) {
    await assert.rejects(requestHttps(target, pin, new AbortController().signal, transport), /HTTPS|hostname|public addresses|credentials|URL/i);
  }
  assert.equal(requests, 0);
});

test('transport preserves separate X-Robots-Tag fields from Node headersDistinct', async () => {
  const fields = ['otherbot: noindex', 'noindex'];
  const mock = fakeRequest({ headers: { 'content-type': 'text/html', 'x-robots-tag': fields.join(', ') }, distinct: { 'content-type': ['text/html'], 'x-robots-tag': fields } });
  const response = await requestHttps(validateRemoteUrl(remote), publicIp, new AbortController().signal, mock.request);
  assert.deepEqual(response.headers['x-robots-tag'], fields);
  const deps = fakeDependencies([response]);
  const report = await readAuditInput({ url: remote }, deps.dependencies);
  assert.deepEqual(report.headers['x-robots-tag'], fields);
  assert.deepEqual(report.headerUnavailable, []);
});

test('transport rejects streaming overflow, changed socket address, premature end and malformed headers', async () => {
  const cases = [
    [{ chunks: [Buffer.alloc(MAX_HTML_BYTES), Buffer.alloc(1)] }, /byte limit/i],
    [{ remoteAddress: '127.0.0.1' }, /connection address/i],
    [{ incomplete: true }, /prematurely/i],
    [{ headers: { 'content-type': 'application/json' } }, /not HTML/i],
    [{ headers: { 'content-type': 'text/html', 'content-encoding': 'br' } }, /compressed/i],
    [{ statusCode: 302, headers: { location: '/one' }, distinct: { location: ['/one', '/two'] } }, /ambiguous/i],
  ];
  for (const [options, expected] of cases) {
    const mock = fakeRequest(options);
    await assert.rejects(requestHttps(validateRemoteUrl(remote), publicIp, new AbortController().signal, mock.request), expected);
    assert.equal(mock.result.destroyed, true);
  }
  const redirect = fakeRequest({ statusCode: 302, headers: { location: '/next' }, chunks: [Buffer.alloc(MAX_HTML_BYTES + 1)] });
  const response = await requestHttps(validateRemoteUrl(remote), publicIp, new AbortController().signal, redirect.request);
  assert.equal(response.body.length, 0);
  assert.equal(redirect.result.responseDestroyed, true);
});
