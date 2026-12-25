import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml, decodeHtmlReferences, HTML_LIMITS } from '../src/html.mjs';

const tags = (parsed, name) => parsed.elements.filter(item => item.tag === name);

test('extracts ordered static metadata, quoted delimiters and lowercase attributes', () => {
  const source = '<!DOCTYPE html><HTML LANG="en"><HEAD><TITLE>Static &amp; safe</TITLE>' +
    '<META NAME="description" CONTENT="A > B &quot;x&quot;">' +
    '<LINK REL="canonical" HREF=https://example.test/page></HEAD>' +
    '<body><h1>Hello <em>world</em></h1><p>A paragraph.</p></body></HTML>';
  const parsed = parseHtml(source);
  assert.equal(parsed.title, 'Static & safe');
  assert.equal(tags(parsed, 'meta')[0].attrs.content, 'A > B "x"');
  assert.equal(tags(parsed, 'link')[0].attrs.href, 'https://example.test/page');
  assert.equal(tags(parsed, 'html')[0].attrs.lang, 'en');
  assert.equal(tags(parsed, 'h1')[0].text, 'Hello world');
  assert.equal(parsed.visibleText, 'Hello world A paragraph.');
  assert.deepEqual(parsed.diagnostics, []);
  const meta = tags(parsed, 'meta')[0];
  assert.ok(source.slice(meta.offset, meta.endOffset).startsWith('<META'));
  assert.equal(parsed.elements[meta.parentIndex].tag, 'head');
});

test('retains raw JSON-LD verbatim and does not parse raw script or style as markup', () => {
  const raw = '{"@type":"Thing","name":"a &amp; b <img src=x>","value":"\"<meta>\""}';
  const input = '<script type="application/ld+json">' + raw + '</SCRIPT >' +
    '<style>body::before{content:"<h1>fake</h1>"}</style><h1>Real heading</h1>';
  const result = parseHtml(input);
  assert.equal(tags(result, 'script')[0].text, raw);
  assert.equal(tags(result, 'img').length, 0);
  assert.equal(tags(result, 'meta').length, 0);
  assert.deepEqual(tags(result, 'h1').map(x => x.text), ['Real heading']);
  assert.equal(result.visibleText, 'Real heading');
});

test('ignores comments, declarations and bogus processing markup', () => {
  const result = parseHtml('<!-- <meta name=bad content=x> --!>' +
    '<!DOCTYPE html SYSTEM "a>b"><![CDATA[<img>]]><?ignored?>' +
    '<!-- ordinary <title>Fake</title> --><title>Real</title>');
  assert.equal(result.title, 'Real');
  assert.equal(tags(result, 'meta').length, 0);
  assert.equal(tags(result, 'img').length, 0);
  assert.equal(tags(result, 'title').length, 1);
});

test('omits inert template, SVG, MathML and noscript descendants', () => {
  const result = parseHtml('<template><meta name=robots content=noindex><title>Trap</title>' +
    '<script>"</template>"</script></template>' +
    '<svg><title>Graphic</title><a href="https://example.test">Link</a></svg>' +
    '<math><mi>n</mi></math><noscript><h1>Fallback</h1></noscript>' +
    '<title>Page title</title><h1>Page heading</h1>');
  assert.equal(result.title, 'Page title');
  assert.equal(tags(result, 'meta').length, 0);
  assert.equal(tags(result, 'script').length, 0);
  assert.equal(tags(result, 'a').length, 0);
  assert.deepEqual(tags(result, 'h1').map(x => x.text), ['Page heading']);
  assert.equal(result.visibleText, 'Page heading');
});

test('first duplicate attribute wins and attributes cannot pollute object prototypes', () => {
  const result = parseHtml('<img ALT="first" alt="second" __proto__="literal" constructor="other"><hr>');
  const img = tags(result, 'img')[0];
  assert.equal(img.attrs.alt, 'first');
  assert.equal(Object.getPrototypeOf(img.attrs), null);
  assert.equal(img.attrs.__proto__, 'literal');
  assert.equal(img.attrs.constructor, 'other');
  assert.ok(result.diagnostics.some(x => /Duplicate attribute/.test(x)));
});

test('static hidden and ancestry flags prevent hidden text counting as visible', () => {
  const result = parseHtml('<main><label>Full name <input id="n"></label>' +
    '<button><span hidden>Secret</span><img alt="Submit"><b>Go</b></button></main>' +
    '<aside hidden><h1>Hidden heading</h1></aside>');
  const label = tags(result, 'label')[0];
  const input = tags(result, 'input')[0];
  const button = tags(result, 'button')[0];
  const img = tags(result, 'img')[0];
  assert.equal(result.elements[input.parentIndex], label);
  assert.equal(result.elements[img.parentIndex], button);
  assert.equal(button.text, 'Go');
  assert.equal(tags(result, 'span')[0].hidden, true);
  assert.equal(tags(result, 'h1')[0].hidden, true);
  assert.equal(result.visibleText, 'Full name Go');
});

test('basic entity decoding is one-pass and never expands unknown/declaration references', () => {
  assert.equal(decodeHtmlReferences('&amp;lt; &#65; &#x1f680; &nbsp; &unknown; &#0; &#xD800;'),
    '&lt; A 🚀 \u00a0 &unknown; \ufffd \ufffd');
  assert.equal(decodeHtmlReferences('&amp &lt &#65'), '&amp &lt &#65');
});

test('recovers common omitted end tags and flags malformed nesting conservatively', () => {
  const result = parseHtml('<html><head><title>Example</title><body><p>First<p>Second' +
    '<ul><li>Uno<li>Dos</ul><div><strong>Nested</div></body></html>');
  assert.deepEqual(tags(result, 'p').map(x => x.text), ['First', 'Second']);
  assert.deepEqual(tags(result, 'li').map(x => x.text), ['Uno', 'Dos']);
  assert.equal(result.title, 'Example');
  assert.ok(result.diagnostics.some(x => /Mismatched/.test(x)));
});

test('unterminated attributes/comments/raw text do not create fake findings', () => {
  const a = parseHtml('<p>Start</p><div title="unterminated <meta name=robots content=noindex>');
  assert.equal(tags(a, 'meta').length, 0);
  assert.ok(a.diagnostics.some(x => /Unterminated quoted/.test(x)));
  const b = parseHtml('<h1>Before</h1><!-- <h1>Hidden</h1>');
  assert.equal(tags(b, 'h1').length, 1);
  assert.ok(b.diagnostics.some(x => /Unterminated comment/.test(x)));
  const c = parseHtml('<script>literal <meta name=robots content=noindex>');
  assert.equal(tags(c, 'meta').length, 0);
  assert.ok(c.diagnostics.some(x => /Unterminated raw/.test(x)));
});

test('HTML self-closing marker does not falsely close non-void raw elements', () => {
  const result = parseHtml('<script/><meta name=robots content=noindex></script><img alt=x>');
  assert.equal(tags(result, 'meta').length, 0);
  assert.equal(tags(result, 'img').length, 1);
  assert.ok(result.diagnostics.some(x => /Self-closing/.test(x)));
});

test('retains untrusted strings as inert values, including literal markup and scripts', () => {
  const source = '<title>&lt;img src=x onerror=evil()&gt;</title>' +
    '<a href="javascript:alert(1)">Text &lt;script&gt;</a><script>throw new Error("never execute")</script>';
  const result = parseHtml(source);
  assert.equal(result.title, '<img src=x onerror=evil()>');
  assert.equal(tags(result, 'img').length, 0);
  assert.equal(tags(result, 'a')[0].attrs.href, 'javascript:alert(1)');
  assert.equal(result.visibleText, 'Text <script>');
});

test('enforces size, nesting, element and attribute resource limits', () => {
  assert.throws(() => parseHtml('x'.repeat(HTML_LIMITS.inputChars + 1)), RangeError);
  assert.throws(() => parseHtml(42), TypeError);
  const nested = parseHtml('<div>'.repeat(HTML_LIMITS.depth + 2) + '<h1>After limit</h1>');
  assert.ok(nested.diagnostics.some(x => /depth limit/.test(x)));
  assert.equal(tags(nested, 'h1').length, 0);
  const many = parseHtml('<br>'.repeat(HTML_LIMITS.elements + 2));
  assert.equal(many.elements.length, HTML_LIMITS.elements);
  assert.ok(many.diagnostics.some(x => /Element limit/.test(x)));
  const attrs = parseHtml('<img ' + Array.from({length: HTML_LIMITS.attributes + 2}, (_, i) => 'x' + i + '=y').join(' ') + '>');
  assert.equal(Object.keys(attrs.elements[0].attrs).length, HTML_LIMITS.attributes);
  assert.ok(attrs.diagnostics.some(x => /Attribute count limit/.test(x)));
});

test('bounds raw/ordinary/visible text and signals incomplete text', () => {
  const result = parseHtml('<script>' + 'x'.repeat(HTML_LIMITS.rawTextChars + 1) +
    '</script><main>' + 'a'.repeat(HTML_LIMITS.visibleTextChars + 1) + '</main>');
  assert.equal(tags(result, 'script')[0].text.length, HTML_LIMITS.rawTextChars);
  assert.equal(tags(result, 'main')[0].text.length, HTML_LIMITS.elementTextChars);
  assert.ok(result.visibleText.length <= HTML_LIMITS.visibleTextChars);
  assert.ok(result.visibleText.length >= HTML_LIMITS.visibleTextChars - 1);
  assert.ok(result.diagnostics.some(x => /Raw text limit/.test(x)));
  assert.ok(result.diagnostics.some(x => /Element text limit/.test(x)));
  assert.ok(result.diagnostics.some(x => /Visible text limit/.test(x)));
});

test('handles large comment clusters without repeated alternative-closing scans', () => {
  const result = parseHtml('<!-- comment -->'.repeat(30_000) + '<h1>Final</h1>');
  assert.equal(result.visibleText, 'Final');
  assert.deepEqual(tags(result, 'h1').map(x => x.text), ['Final']);
  assert.deepEqual(result.diagnostics, []);
});


test('fails closed on legacy double-escaped script text instead of parsing ambiguous fake tags', () => {
  const result = parseHtml('<script><!--<script></script><meta name=robots content=noindex></script><h1>Later</h1>');
  assert.equal(tags(result, 'meta').length, 0);
  assert.equal(tags(result, 'h1').length, 0);
  assert.ok(result.diagnostics.some(x => /legacy script escaping/.test(x)));
});

test('does not treat HTML template descendants as XML self-closing elements', () => {
  const result = parseHtml('<template><script/>literal </template><meta name=robots content=noindex></script></template><h1>Real</h1>');
  assert.equal(tags(result, 'meta').length, 0);
  assert.deepEqual(tags(result, 'h1').map(x => x.text), ['Real']);
});


test('textarea is a visible native control without including its value in page text', () => {
  const result = parseHtml('<label>Message<textarea>Raw &amp; example</textarea></label>' +
    '<div hidden><textarea>Hidden default</textarea></div><textarea hidden>Explicitly hidden</textarea>');
  const [visible, inherited, explicit] = tags(result, 'textarea');
  assert.equal(visible.hidden, false);
  assert.equal(visible.text, 'Raw & example');
  assert.equal(tags(result, 'label')[0].text, 'Message');
  assert.equal(inherited.hidden, true);
  assert.equal(explicit.hidden, true);
  assert.equal(result.visibleText, 'Message');
});

test('inert ancestry is explicitly tracked separately from visual hidden state', () => {
  const result = parseHtml('<section inert><button>Disabled by ancestry</button></section><button>Free</button>');
  const [inert, ordinary] = tags(result, 'button');
  assert.equal(inert.inert, true);
  assert.equal(inert.hidden, false);
  assert.equal(ordinary.inert, false);
  assert.equal(result.visibleText, 'Disabled by ancestry Free');
});
