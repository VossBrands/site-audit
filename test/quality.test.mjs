import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkQuality } from '../src/quality.mjs';

const element = (tag, attrs = {}, text = '', parentIndex = null, hidden = false) => ({
  tag, attrs, text, parentIndex, hidden, offset: 0,
});
const file = (url = undefined) => ({ mode: 'file', url, html: '' });
const findings = (elements, input = file()) => checkQuality({input, parsed: {elements}});
const byId = (items, id) => {
  const result = items.find((item) => item.id === id);
  assert.ok(result, `Missing finding ${id}`);
  return result;
};

test('quality returns a stable set of unique, bounded schema findings', () => {
  const result = findings([]);
  assert.equal(result.length, 12);
  assert.equal(new Set(result.map((x) => x.id)).size, result.length);
  for (const item of result) {
    assert.deepEqual(Object.keys(item).sort(), [
      'category', 'evidence', 'id', 'message', 'recommendation', 'severity', 'status',
    ]);
    assert.ok(['accessibility', 'security', 'performance'].includes(item.category));
    assert.ok(['pass', 'fail', 'not_applicable', 'unverified'].includes(item.status));
    assert.ok(['info', 'low', 'medium', 'high'].includes(item.severity));
    assert.ok(Object.values(item).every((value) => typeof value === 'string' && value.length <= 512));
  }
  assert.equal(byId(result, 'performance-runtime-metrics').status, 'unverified');
  assert.equal(byId(result, 'a11y-rendered-coverage').status, 'unverified');
});

test('present meaningful and empty decorative alt both count as presence, hidden images excluded', () => {
  const result = findings([
    element('img', {alt: 'A diagram'}),
    element('img', {alt: ''}),
    element('div', {hidden: ''}),
    element('img', {}, '', 2),
    element('img', {}, '', null, true),
    element('div', {'aria-hidden':'true'}),
    element('img', {}, '', 5),
  ]);
  const images = byId(result, 'a11y-img-alt');
  assert.equal(images.status, 'pass');
  assert.match(images.evidence, /Images inspected: 2; missing alt: 0; empty or whitespace alt: 1/);
});

test('missing-alt source finding does not echo image URL or text', () => {
  const result = findings([element('img', {src:'https://example.test/PRIVATE_IMAGE_TOKEN'})]);
  const images = byId(result, 'a11y-img-alt');
  assert.equal(images.status, 'fail');
  assert.match(images.evidence, /missing alt: 1/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_IMAGE_TOKEN|example\.test/);
});

test('duplicate IDs count groups and elements without leaking identifiers; matching is case sensitive', () => {
  const result = findings([
    element('div', {id:'PRIVATE_ID'}), element('span', {id:'PRIVATE_ID'}),
    element('input', {id:'Other'}), element('label', {id:'other'}),
    element('b', {id:''}), element('i', {id:''}),
  ]);
  const duplicates = byId(result, 'a11y-duplicate-id');
  assert.equal(duplicates.status, 'fail');
  assert.match(duplicates.evidence, /Repeated ID groups: 1; elements in those groups: 2/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_ID/);
});

test('static control cues include button text and image alt, associated labels, references and defaults', () => {
  const result = findings([
    element('button', {}, 'Submit'),
    element('button'),
    element('img', {alt:'Icon cue'}, '', 1),
    element('label', {for:'name'}, 'Name'),
    element('input', {id:'name'}),
    element('label', {}, 'Search'),
    element('span', {}, '', 5),
    element('input', {type:'search'}, '', 6),
    element('span', {id:'title'}, 'Comment'),
    element('textarea', {'aria-labelledby':'title'}),
    element('select', {'aria-label':'Quantity'}),
    element('input', {type:'image', alt:'Send'}),
    element('input', {type:'button', value:'Reset'}),
    element('input', {type:'submit'}),
    element('input', {type:'hidden'}),
    element('div', {'aria-hidden':'true'}),
    element('button', {}, '', 15),
  ]);
  const names = byId(result, 'a11y-control-name-cues');
  assert.equal(names.status, 'pass');
  assert.match(names.evidence, /Native controls inspected: 9; with a cue: 9; without a recognized cue: 0/);
});

test('unknown control names are unverified, not a computed accessibility failure', () => {
  const result = findings([
    element('input', {placeholder:'PRIVATE_PLACEHOLDER'}),
    element('button', {'aria-labelledby':'missing'}),
    element('label', {for:'duplicate'}, 'Label'),
    element('input', {id:'duplicate'}),
    element('div', {id:'duplicate'}),
    element('span', {id:'ref'}, 'A label'),
    element('span', {id:'ref'}, 'Another label'),
    element('textarea', {'aria-labelledby':'ref'}),
    element('label', {for:'wrong'}, 'Other label'),
    element('input', {id:'actual'}, '', 8),
    element('button', {title:'Named'}),
  ]);
  const names = byId(result, 'a11y-control-name-cues');
  assert.equal(names.status, 'unverified');
  assert.match(names.evidence, /Native controls inspected: 6; with a cue: 1; without a recognized cue: 5/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PLACEHOLDER/);
});

test('malformed or absent parent indices do not cause ancestry traversal loops', () => {
  const result = findings([
    element('label', {}, 'Label', 1),
    element('input', {}, '', 1),
    element('button', {'aria-label':'Cue'}, '', 500),
    element('button', {}, '', -1),
  ]);
  const names = byId(result, 'a11y-control-name-cues');
  assert.equal(names.status, 'unverified');
  assert.match(names.evidence, /Native controls inspected: 3; with a cue: 1; without a recognized cue: 2/);
});

test('HTTPS source context reports explicit HTTP resources/actions but excludes navigation and canonical URLs', () => {
  const result = findings([
    element('script', {src:'http://example.test/script?secret=PRIVATE_SECRET'}),
    element('img', {src:'https://example.test/img'}),
    element('img', {src:'//example.test/img'}),
    element('link', {rel:'stylesheet', href:'HTTP://example.test/style'}),
    element('link', {rel:'canonical', href:'http://example.test/other'}),
    element('a', {href:'http://example.test/navigation'}, 'Link'),
    element('form', {action:'http://example.test/form'}),
    element('button', {formaction:'https://example.test/form'}),
  ], file('https://example.test/page'));
  const resources = byId(result, 'security-insecure-resource-reference');
  const forms = byId(result, 'security-insecure-form-action');
  assert.equal(resources.status, 'fail');
  assert.match(resources.evidence, /Resource attributes inspected: 4; explicit HTTP: 2/);
  assert.equal(forms.status, 'fail');
  assert.match(forms.evidence, /Action attributes inspected: 2; explicit HTTP: 1/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SECRET|example\.test/);
});

test('unknown or HTTP-only document contexts do not claim HTTPS mixed-content results', () => {
  const fixture = [element('script', {src:'http://example.test/file'})];
  assert.equal(byId(findings(fixture), 'security-insecure-resource-reference').status, 'unverified');
  assert.equal(byId(findings(fixture, file('http://example.test/')), 'security-insecure-resource-reference').status, 'not_applicable');
});

test('headers are observed only for actual URL-mode response metadata, never inferred from file mode', () => {
  const local = findings([], {mode:'file', url:'https://example.test', status:200, headers:{
    'Content-Security-Policy':"default-src 'self'",
    'Strict-Transport-Security':'max-age=100',
    'X-Content-Type-Options':'nosniff',
  }});
  for (const id of ['security-csp-header','security-hsts-header','security-nosniff-header']) {
    assert.equal(byId(local, id).status, 'unverified');
  }
  const actual = findings([], {mode:'url', url:'https://example.test', status:200, headers:{
    'Content-Security-Policy':"default-src PRIVATE_HEADER",
    'STRICT-TRANSPORT-SECURITY':'max-age=100',
    'x-content-type-options':['nosniff'],
  }});
  for (const id of ['security-csp-header','security-hsts-header','security-nosniff-header']) {
    assert.equal(byId(actual, id).status, 'pass');
    assert.match(byId(actual,id).message, /policy not validated/);
  }
  assert.doesNotMatch(JSON.stringify(actual), /PRIVATE_HEADER/);
});

test('missing enforcing CSP with report-only header remains low-severity presence finding, not confirmed vulnerability', () => {
  const actual = findings([], {mode:'url', url:'https://example.test/', status:200, headers:{
    'content-security-policy-report-only':"default-src 'none'",
  }});
  const csp = byId(actual, 'security-csp-header');
  assert.equal(csp.status, 'fail');
  assert.equal(csp.severity, 'low');
  assert.match(csp.message, /absence alone is not a confirmed vulnerability/);
  const http = findings([], {mode:'url', url:'http://example.test/', status:200, headers:{}});
  assert.equal(byId(http, 'security-hsts-header').status, 'not_applicable');
});

test('viewport declarations and restrictive directives are static observations, runtime remains unverified', () => {
  const result = findings([
    element('meta', {name:'VIEWPORT', content:'width=device-width, initial-scale=1, user-scalable=no'}),
    element('meta', {name:'viewport', content:'width=device-width; maximum-scale=1.5'}),
  ]);
  assert.equal(byId(result, 'performance-viewport-marker').status, 'pass');
  const zoom = byId(result, 'a11y-viewport-zoom');
  assert.equal(zoom.status, 'fail');
  assert.match(zoom.evidence, /with recognized zoom restriction: 2/);
  assert.equal(byId(result, 'performance-runtime-metrics').status, 'unverified');
  assert.equal(byId(findings([]), 'performance-viewport-marker').status, 'fail');
});

test('malformed caller input fails closed without echoing raw content', () => {
  assert.throws(() => checkQuality({parsed:{elements:'PRIVATE_CONTENT'}}),
    {name:'TypeError', message:'Parsed elements are required.'});
});

test('integrates with the static HTML parser on wrapped labels and image-only buttons', async () => {
  const {parseHtml} = await import('../src/html.mjs');
  const parsed = parseHtml(`<!doctype html><html lang="en"><head>
    <title>Fixture</title><meta name="viewport" content="width=device-width, initial-scale=1">
    </head><body><label>Name <input id="q"></label>
    <button><img alt="Proceed" src="http://example.test/image"></button><img alt="">
    <div hidden><img src="http://example.test/hidden"></div>
    <form action="http://example.test/collect"><input type="hidden"></form>
    </body></html>`);
  const result = checkQuality({input:file('https://example.test/'), parsed});
  assert.match(byId(result, 'a11y-img-alt').evidence, /Images inspected: 2; missing alt: 0/);
  assert.equal(byId(result, 'a11y-img-alt').status, 'pass');
  assert.match(byId(result, 'a11y-control-name-cues').evidence, /Native controls inspected: 2; with a cue: 2/);
  assert.equal(byId(result, 'a11y-control-name-cues').status, 'pass');
  assert.equal(byId(result, 'security-insecure-resource-reference').status, 'fail');
  assert.equal(byId(result, 'security-insecure-form-action').status, 'fail');
  assert.equal(byId(result, 'performance-viewport-marker').status, 'pass');
});

test('raw textarea controls count, but inert and hidden controls do not', async () => {
  const {parseHtml} = await import('../src/html.mjs');
  const parsed = parseHtml('<textarea>Value only</textarea><textarea aria-label="Comment"></textarea><div inert><textarea></textarea><button></button></div><div hidden><textarea></textarea></div>');
  const names = byId(checkQuality({input:file(), parsed}), 'a11y-control-name-cues');
  assert.equal(names.status, 'unverified');
  assert.match(names.evidence, /Native controls inspected: 2; with a cue: 1; without a recognized cue: 1/);
});

test('descendant aria-hidden text alone is not a recognized button naming cue', async () => {
  const {parseHtml} = await import('../src/html.mjs');
  const parsed = parseHtml('<button><span aria-hidden="true">Decorative icon</span></button><button aria-label="Named"><span aria-hidden="true">Other icon</span></button>');
  const names = byId(checkQuality({input:file(), parsed}), 'a11y-control-name-cues');
  assert.equal(names.status, 'unverified');
  assert.match(names.evidence, /Native controls inspected: 2; with a cue: 1; without a recognized cue: 1/);
});

test('explicit HTTP scheme references need not contain double slashes', async () => {
  const {parseHtml} = await import('../src/html.mjs');
  const parsed = parseHtml('<img src="http:example.test/image.png"><form action="HTTP:example.test/form"></form><script src="h&#x09;ttp://example.test/resource"></script>');
  const result = checkQuality({input:file('https://example.test/'), parsed});
  assert.equal(byId(result, 'security-insecure-resource-reference').status, 'fail');
  assert.match(byId(result, 'security-insecure-resource-reference').evidence, /Resource attributes inspected: 2; explicit HTTP: 2/);
  assert.equal(byId(result, 'security-insecure-form-action').status, 'fail');
});

test('bounded parser truncation marks absent or unverified signals instead of false assurances', async () => {
  const {parseHtml} = await import('../src/html.mjs');
  const parsed = parseHtml('<html><head>' + '<x>'.repeat(128) + '<meta name="viewport" content="width=device-width">');
  assert.ok(parsed.diagnostics.length > 0);
  const result = checkQuality({input:file('https://example.test/'), parsed});
  for (const id of ['performance-viewport-marker', 'a11y-img-alt', 'a11y-control-name-cues', 'security-insecure-resource-reference', 'a11y-duplicate-id', 'a11y-viewport-zoom']) {
    assert.equal(byId(result, id).status, 'unverified', id);
    assert.match(byId(result, id).evidence, /Parser diagnostics limit source coverage/);
  }
  const observedIssue = checkQuality({input:file(), parsed:{elements:[element('img')], diagnostics:['bounded']}});
  assert.equal(byId(observedIssue, 'a11y-img-alt').status, 'fail');
});

test('unsafely retained response headers are unverified rather than absent', () => {
  const result = findings([], {mode:'url', url:'https://example.test/', status:200,
    headers:{}, headerUnavailable:['content-security-policy','strict-transport-security','x-content-type-options']});
  for (const id of ['security-csp-header','security-hsts-header','security-nosniff-header']) {
    assert.equal(byId(result, id).status, 'unverified');
    assert.match(byId(result, id).evidence, /could not safely be retained/);
  }
});
