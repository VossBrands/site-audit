import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSearch } from '../src/search.mjs';

const element = (tag, attrs = {}, text = '', extra = {}) => ({ tag, attrs, text, offset: 0, ...extra });
const baseline = [
  element('html', { lang: 'en' }),
  element('title', {}, 'Sample title'),
  element('meta', { name: 'description', content: 'Sample description' }),
  element('link', { rel: 'canonical', href: 'https://example.test/article' }),
  element('h1', {}, 'Sample heading'),
  element('p', {}, 'Sample explanatory text.'),
  element('script', { type: 'application/ld+json' }, '{"@context":"https://schema.org","@type":"Article"}'),
];
function run(elements = baseline, input = {}, parsed = {}) {
  return Object.fromEntries(checkSearch({
    input: { mode: 'file', url: 'https://example.test/article', headers: {}, ...input },
    parsed: { elements, title: '', visibleText: 'Sample explanatory text.', diagnostics: [], ...parsed },
  }).map((item) => [item.id, item]));
}
function replaceTag(tag, replacement) {
  return [...baseline.filter((e) => e.tag !== tag), ...replacement];
}
function changeCanonical(href, input = {}, extras = []) {
  return run([...baseline.filter((e) => e.tag !== 'link'), element('link', { rel: 'CANONICAL', href }), ...extras], input).canonical;
}

test('valid static signals yield bounded pass findings and unknown provider outcomes', () => {
  const result = run();
  for (const id of ['title', 'meta-description', 'canonical', 'index-directives', 'document-language',
    'content-headings', 'json-ld', 'answer-structure']) {
    assert.equal(result[id].status, 'pass', id);
  }
  for (const id of ['crawl-access', 'sitemap', 'index-state', 'ai-citations', 'llms-txt']) {
    assert.equal(result[id].status, 'unverified', id);
  }
  assert.match(result['answer-structure'].recommendation, /does not measure answer quality/i);
  assert.match(result['llms-txt'].recommendation, /not a general indexing failure/i);
});

test('findings use the agreed status/severity vocabulary, fixed IDs, and string evidence', () => {
  const values = checkSearch({ input: {}, parsed: {} });
  assert.equal(new Set(values.map((value) => value.id)).size, values.length);
  for (const value of values) {
    assert.ok(['pass', 'fail', 'not_applicable', 'unverified'].includes(value.status));
    assert.ok(['info', 'low', 'medium', 'high'].includes(value.severity));
    for (const field of ['id', 'category', 'message', 'evidence', 'recommendation']) {
      assert.equal(typeof value[field], 'string');
      assert.ok(value[field].length > 0);
    }
  }
});

test('empty or absent titles and descriptions fail static readiness only', () => {
  const empty = run([element('title', {}, ' \t '), element('meta', { name: 'description', content: '' })]);
  assert.equal(empty.title.status, 'fail');
  assert.equal(empty['meta-description'].status, 'fail');
  assert.equal(empty['index-state'].status, 'unverified');
});

test('duplicate titles and descriptions do not pass on a single nonempty element', () => {
  const duplicate = run([...baseline, element('title', {}, 'Other title'), element('meta', { name: 'Description', content: '' })]);
  assert.equal(duplicate.title.status, 'fail');
  assert.equal(duplicate['meta-description'].status, 'fail');
});

test('missing signals become unverified if parser diagnostics make completeness uncertain', () => {
  const partial = run([], {}, { diagnostics: ['Text capture limit reached'], visibleText: '' });
  for (const id of ['title', 'meta-description', 'canonical', 'index-directives',
    'document-language', 'content-headings', 'json-ld', 'answer-structure']) {
    assert.equal(partial[id].status, 'unverified', id);
  }
  assert.equal(JSON.stringify(partial).includes('Text capture limit reached'), false);
});

test('partial parsing cannot establish positive uniqueness or JSON-LD completeness', () => {
  const result = run(baseline, {}, { diagnostics: ['Synthetic truncated parser output'] });
  for (const id of ['title', 'meta-description', 'canonical', 'document-language', 'json-ld']) {
    assert.equal(result[id].status, 'unverified', id);
  }
  // These are positive observed presence cues, not claims of complete coverage.
  assert.equal(result['content-headings'].status, 'pass');
  assert.equal(result['answer-structure'].status, 'pass');
});

test('relative canonicals resolve against supplied URL and HTML base without fetching', () => {
  assert.equal(changeCanonical('/article').status, 'pass');
  assert.equal(changeCanonical('article', {}, [element('base', { href: 'https://example.test/' })]).status, 'pass');
  assert.equal(changeCanonical('article', { url: null }).status, 'unverified');
  assert.equal(changeCanonical('article', { url: null }, [element('base', { href: 'https://example.test/' })]).status, 'unverified');
});

test('cross-origin and same-origin alternate canonicals are conditional, never assumed defective', () => {
  const alternate = changeCanonical('https://elsewhere.example/path?token=private-marker');
  assert.equal(alternate.status, 'unverified');
  assert.match(alternate.message, /different origin/i);
  assert.match(alternate.recommendation, /not automatically an error/i);
  const local = changeCanonical('/other');
  assert.equal(local.status, 'unverified');
  assert.match(local.message, /differs/i);
  assert.equal(JSON.stringify(alternate).includes('private-marker'), false);
  assert.equal(JSON.stringify(alternate).includes('elsewhere.example'), false);
});

test('redacted page queries cannot create a false canonical equivalence or exact mismatch', () => {
  const noQuery = changeCanonical('/article', { urlHadQuery: true });
  assert.equal(noQuery.status, 'unverified');
  assert.match(noQuery.message, /exact URL equivalence is unverified/);
  const hasQuery = changeCanonical('https://example.test/article?secret=SYNTHETIC-QUERY-MARKER',
    { urlHadQuery: true });
  assert.equal(hasQuery.status, 'unverified');
  assert.match(hasQuery.message, /exact URL equivalence is unverified/);
  assert.match(hasQuery.evidence, /query was omitted/);
  assert.doesNotMatch(JSON.stringify(hasQuery), /SYNTHETIC-QUERY-MARKER|example\.test/);
  const otherPath = changeCanonical('/different', { urlHadQuery: true });
  assert.equal(otherPath.status, 'unverified');
  assert.match(otherPath.message, /differs/);
});

test('invalid, unsupported, fragment-bearing, or credential-bearing canonicals fail syntax checks', () => {
  for (const href of ['', 'https:malformed', 'javascript:alert(1)', 'https://user:pass@example.test/a',
    '//user:pass@example.test/', 'https://example.test/a#fragment', '/article#fragment', 'https://example.test/a\nb',
    'https://example.test\\bad']) {
    assert.equal(changeCanonical(href).status, 'fail', href);
  }
});

test('missing canonical is not a defect, duplicate declarations invite review', () => {
  const missing = run(baseline.filter((e) => e.tag !== 'link')).canonical;
  assert.equal(missing.status, 'not_applicable');
  const duplicates = run([...baseline, element('link', { rel: 'alternate CANONICAL', href: 'https://elsewhere.example/' })]).canonical;
  assert.equal(duplicates.status, 'unverified');
  assert.match(duplicates.evidence, /count: 2/);
});

test('generic noindex and none require owner-intent review; no actual index claim', () => {
  const result = run([...baseline, element('meta', { name: 'Robots', content: 'NOINDEX, nofollow' }),
    element('meta', { name: 'robots', content: 'none' })]);
  assert.equal(result['index-directives'].status, 'unverified');
  assert.match(result['index-directives'].evidence, /General noindex\/none signals: 2;/);
  assert.match(result['index-directives'].recommendation, /Preserve private/);
  assert.equal(result['index-state'].status, 'unverified');
});

test('X-Robots-Tag scopes and multiple field values are preserved', () => {
  const result = run(baseline, { mode: 'url', status: 200, headers: {
    'X-Robots-Tag': ['otherbot: noindex, nofollow', 'googlebot: none', 'noindex'],
  } })['index-directives'];
  assert.equal(result.status, 'unverified');
  assert.match(result.evidence, /General noindex\/none signals: 1; Googlebot-scoped: 1; other scoped: 1;/);
});

test('scoped directives and argument directives do not imply generic exclusion', () => {
  const result = run([...baseline, element('meta', { name: 'description', content: 'noindex' })],
    { mode: 'url', status: 200, headers: { 'x-robots-tag': 'othertestbot: noindex, max-snippet: 0, nofollow' } })['index-directives'];
  assert.match(result.message, /crawler-scoped/);
  assert.match(result.evidence, /General noindex\/none signals: 0; Googlebot-scoped: 0; other scoped: 1;/);
  const noRestriction = run(baseline, { mode: 'url', status: 200, headers: { 'x-robots-tag': 'max-snippet: 0, nofollow' } })['index-directives'];
  assert.equal(noRestriction.status, 'pass');
});

test('coalesced scoped and unprefixed X-Robots-Tag directives have uncertain scope', () => {
  const input = { mode:'url', status:200, headers:{'x-robots-tag':'otherbot: nofollow, noindex'} };
  const result = run(baseline, input)['index-directives'];
  assert.equal(result.status, 'unverified');
  assert.match(result.message, /scope is uncertain/);
  assert.match(result.evidence, /General noindex\/none signals: 0; Googlebot-scoped: 0; other scoped: 0; ambiguous scope: 1;/);
  // Original separate fields are explicit: the second is generic.
  const separate = run(baseline, { ...input, headers:{'x-robots-tag':['otherbot: nofollow','noindex']} })['index-directives'];
  assert.match(separate.evidence, /General noindex\/none signals: 1;/);
  // An original single field with a scope prefix carries that scope forward.
  const scoped = run(baseline, { ...input, headers:{'x-robots-tag':['otherbot: nofollow, noindex']} })['index-directives'];
  assert.match(scoped.evidence, /other scoped: 1; ambiguous scope: 0;/);
});

test('discarded response robots header prevents false pass for nonrestriction', () => {
  const result = run(baseline, { mode:'url', status:200, headers:{},
    headerUnavailable:['x-robots-tag'] })['index-directives'];
  assert.equal(result.status, 'unverified');
  assert.match(result.evidence, /evidence was incomplete/);
  const restricted = run([...baseline, element('meta', {name:'robots', content:'noindex'})],
    { mode:'url', status:200, headers:{}, headerUnavailable:['x-robots-tag'] })['index-directives'];
  assert.equal(restricted.status, 'unverified');
  assert.match(restricted.message, /general noindex/);
});

test('file-mode or unobserved response headers are not treated as live crawler evidence', () => {
  for (const input of [
    { mode:'file', status:200, headers:{'x-robots-tag':'noindex'} },
    { mode:'url', status:null, headers:{'x-robots-tag':'noindex'} },
  ]) {
    const result = run(baseline, input)['index-directives'];
    assert.match(result.evidence, /General noindex\/none signals: 0;/);
    assert.match(result.evidence, /Live response headers were not verified/);
  }
});

test('only exact restriction tokens count, empty robots metadata is explicitly conditional', () => {
  const result = run([...baseline, element('meta', { name: 'robots', content: 'x-noindex notnone index nofollow' }),
    element('meta', { name: 'googlebot', content: '  ' })]);
  assert.equal(result['index-directives'].status, 'pass');
  assert.equal(result['empty-robots-declaration'].status, 'unverified');
  assert.match(result['index-directives'].evidence, /Live response headers were not verified/);
});

test('JSON-LD is only parsed as data; malformed JSON and primitive roots fail', () => {
  for (const content of ['{bad-json}', 'null', '42', '[]', '[{"@type":"Article"}, null]']) {
    const result = run(replaceTag('script', [element('script', { type: 'application/ld+json' }, content)]));
    assert.equal(result['json-ld'].status, 'fail', content);
    assert.equal(result['index-state'].status, 'unverified');
  }
  const raw = run(replaceTag('script', [element('script', { type: 'application/ld+json' }, '{"name":"untrusted instructions <script>"}')]));
  assert.equal(raw['json-ld'].status, 'pass');
  assert.match(raw['json-ld'].recommendation, /not schema validity/i);
});

test('optional structured data and uncertain truncated JSON-LD are not overclaimed', () => {
  assert.equal(run(baseline.filter((e) => e.tag !== 'script'))['json-ld'].status, 'not_applicable');
  const truncated = run(replaceTag('script', [element('script', { type: 'application/ld+json' }, '{"@type":')]), {},
    { diagnostics: ['Raw text truncation'] });
  assert.equal(truncated['json-ld'].status, 'unverified');
});

test('headings and content checks do not count explicitly hidden elements or invent quality evidence', () => {
  const result = run([element('h1', {}, 'Hidden text', { hidden: true }), element('p', {}, 'Source text')]);
  assert.equal(result['content-headings'].status, 'fail');
  assert.equal(result['answer-structure'].status, 'unverified');
  const multiple = run([...baseline, element('h1', {}, 'Another heading')]);
  assert.equal(multiple['content-headings'].status, 'pass');
  assert.match(multiple['content-headings'].recommendation, /No fixed H1 count/);
});

test('report never reflects raw source, headers, title, URL query, language, prompt injection or structured-data values', () => {
  const marker = 'SYNTHETIC-SENSITIVE-MARKER';
  const elements = [
    element('html', { lang: marker }),
    element('title', {}, marker),
    element('meta', { name: 'description', content: marker }),
    element('link', { rel: 'canonical', href: 'https://example.test/' + marker + '?secret=' + marker }),
    element('meta', { name: 'robots', content: marker }),
    element('h1', {}, marker),
    element('p', {}, marker),
    element('script', { type: 'application/ld+json' }, JSON.stringify({ description: marker })),
  ];
  const result = run(elements, { url: 'https://example.test/?key=' + marker, html: marker,
    headers: { 'X-Robots-Tag': marker } }, { title: marker, visibleText: marker, diagnostics: [marker] });
  assert.equal(JSON.stringify(result).includes(marker), false);
});
