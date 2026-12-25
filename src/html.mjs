// Dependency-free, bounded static HTML signal extraction. Not a WHATWG DOM parser.
export const HTML_LIMITS = Object.freeze({
  inputChars: 1024 * 1024,
  elements: 20_000,
  depth: 128,
  attributes: 128,
  attributeChars: 8192,
  elementTextChars: 16 * 1024,
  rawTextChars: 64 * 1024,
  totalTextChars: 4 * 1024 * 1024,
  visibleTextChars: 256 * 1024,
  diagnostics: 32,
});

const VOID = new Set('area base br col embed hr img input keygen link meta param source track wbr'.split(' '));
const RAW = new Set('script style xmp iframe noembed noframes noscript plaintext'.split(' '));
const RCDATA = new Set(['title', 'textarea']);
const SKIP_DESCENDANTS = new Set(['template', 'svg', 'math']);
// A textarea is a visible control; its raw value is excluded independently
// by the raw/RCDATA retention branch, including from ancestor text.
const NON_VISIBLE = new Set(['head', 'title', 'script', 'style', 'template', 'noscript', 'iframe', 'noembed', 'noframes']);
const BLOCK = new Set(('address article aside blockquote br caption dd details dialog div dl dt fieldset figcaption figure footer form ' +
  'h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre section summary table tbody td tfoot th thead tr ul').split(' '));
const HEAD_OK = new Set(['base', 'basefont', 'bgsound', 'link', 'meta', 'title', 'noscript', 'noframes', 'style', 'script', 'template']);
const OPTIONAL = new Set('html head body li dt dd p rt rp optgroup option colgroup thead tbody tfoot tr td th'.split(' '));
const HEADING = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const NAMED = new Map(Object.entries({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  copy: '\u00a9', reg: '\u00ae', trade: '\u2122', ndash: '\u2013', mdash: '\u2014',
  hellip: '\u2026', bull: '\u2022',
}));
const asciiLower = value => value.replace(/[A-Z]/g, ch => ch.toLowerCase());
const whitespace = ch => ch !== undefined && /[\t\n\f\r ]/.test(ch);
const normalize = value => value.replace(/\s+/gu, ' ').trim();
const tagBoundary = ch => ch === undefined || whitespace(ch) || ch === '>' || ch === '/';

// Deliberately only a small set of semicolon-terminated common named and numeric
// references. No recursion, entity declarations or character-reference expansion.
export function decodeHtmlReferences(value) {
  return value.replace(/&(?:#(\d{1,8})|#[xX]([\da-fA-F]{1,8})|([A-Za-z][A-Za-z0-9]{0,31}));/g,
    (whole, decimal, hex, named) => {
      if (named !== undefined) return NAMED.get(named) ?? whole;
      const point = decimal !== undefined ? Number(decimal) : Number.parseInt(hex, 16);
      if (!point || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return '\ufffd';
      return String.fromCodePoint(point);
    });
}

function readTagName(html, i) {
  if (!/[A-Za-z]/.test(html[i] ?? '')) return null;
  const start = i;
  while (i < html.length && !tagBoundary(html[i]) && html[i] !== '<') i++;
  const raw = html.slice(start, i);
  return raw.length <= 128 && /^[A-Za-z][A-Za-z0-9_.:-]*$/.test(raw)
    ? { tag: asciiLower(raw), end: i }
    : { tag: null, end: i };
}

function startToken(html, at, note) {
  const name = readTagName(html, at + 1);
  if (!name) return null;
  if (!name.tag) {
    note('Unsupported or malformed tag name; omitted.');
    // Preserve parser progress and consume the remainder as an inert tag.
    const end = scanMarkupEnd(html, name.end);
    return { invalid: true, end };
  }
  let i = name.end;
  const attrs = Object.create(null);
  let attrCount = 0;
  let selfClosing = false;
  while (i < html.length) {
    while (whitespace(html[i])) i++;
    if (html[i] === '>') return { tag: name.tag, attrs, selfClosing, end: i + 1 };
    if (html[i] === '/' && html[i + 1] === '>') {
      selfClosing = true;
      return { tag: name.tag, attrs, selfClosing, end: i + 2 };
    }
    if (html[i] === '<') {
      note('Unterminated start tag; omitted.');
      return { invalid: true, end: i };
    }
    if (i >= html.length) break;
    const start = i;
    while (i < html.length && !whitespace(html[i]) && !/[=\/>"'<`]/.test(html[i])) i++;
    if (i === start) {
      note('Malformed attribute syntax; ignored.');
      i++;
      continue;
    }
    const attrName = asciiLower(html.slice(start, i));
    while (whitespace(html[i])) i++;
    let value = '';
    if (html[i] === '=') {
      i++;
      while (whitespace(html[i])) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const end = html.indexOf(quote, i + 1);
        if (end < 0) {
          note('Unterminated quoted attribute; omitted remainder.');
          return { invalid: true, end: html.length };
        }
        value = html.slice(i + 1, end);
        i = end + 1;
      } else {
        const valueAt = i;
        while (i < html.length && !whitespace(html[i]) && html[i] !== '>' && html[i] !== '<') i++;
        value = html.slice(valueAt, i);
        if (html[i] === '<') {
          note('Unterminated start tag; omitted.');
          return { invalid: true, end: i };
        }
        if (value === '') note('Missing unquoted attribute value.');
        if (/["'=`]/.test(value)) note('Nonstandard unquoted attribute characters retained.');
      }
    }
    if (Object.hasOwn(attrs, attrName)) {
      note('Duplicate attribute; first occurrence retained.');
      continue;
    }
    if (attrName.length > 128) {
      note('Attribute name limit exceeded; attribute omitted.');
      continue;
    }
    if (attrCount >= HTML_LIMITS.attributes) {
      note('Attribute count limit exceeded; remaining attributes omitted.');
      continue;
    }
    if (value.length > HTML_LIMITS.attributeChars) {
      note('Attribute value limit exceeded; value truncated.');
      value = value.slice(0, HTML_LIMITS.attributeChars);
    }
    attrs[attrName] = decodeHtmlReferences(value);
    attrCount++;
  }
  note('Unterminated start tag; omitted.');
  return { invalid: true, end: html.length };
}

// In declarations and malformed tags, quoted delimiters do not terminate markup.
function scanMarkupEnd(html, i) {
  let quote = null;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i + 1;
  }
  return html.length;
}

function rawClosingIndex(html, at, tag) {
  let i = at;
  while ((i = html.indexOf('</', i)) >= 0) {
    if (asciiLower(html.slice(i + 2, i + 2 + tag.length)) === tag && tagBoundary(html[i + 2 + tag.length])) return i;
    i += 2;
  }
  return -1;
}

export function parseHtml(html) {
  if (typeof html !== 'string') throw new TypeError('HTML input must be a string.');
  if (html.length > HTML_LIMITS.inputChars) throw new RangeError('HTML input exceeds the static parser size limit.');
  const elements = [];
  const stack = [];
  const diagnostics = [];
  const notices = new Set();
  const visibleChunks = [];
  let visibleLength = 0;
  let textBudget = HTML_LIMITS.totalTextChars;
  let title = '';
  let titleSeen = false;
  let pos = 0;

  function note(message) {
    if (notices.has(message)) return;
    if (diagnostics.length < HTML_LIMITS.diagnostics) {
      notices.add(message);
      diagnostics.push(message);
    }
  }

  function appendTo(frame, value) {
    if (!frame?.element || !value) return;
    const room = HTML_LIMITS.elementTextChars - frame.length;
    const allowed = Math.max(0, Math.min(room, value.length, textBudget));
    if (allowed) {
      frame.chunks.push(value.slice(0, allowed));
      frame.length += allowed;
      textBudget -= allowed;
    }
    if (allowed < value.length) {
      if (textBudget === 0) note('Total text retention limit reached; element text may be incomplete.');
      if (room < value.length) note('Element text limit reached; some text truncated.');
    }
  }

  function appendText(value) {
    if (!value || stack.at(-1)?.suppressChildren) return;
    const hidden = Boolean(stack.at(-1)?.hidden);
    // Keep hidden content in its own element but do not contribute it to visible
    // ancestor text. Inline boundaries preserve words; block boundaries add space.
    if (!hidden) {
      const allowed = Math.min(value.length, HTML_LIMITS.visibleTextChars - visibleLength);
      if (allowed) {
        visibleChunks.push(value.slice(0, allowed));
        visibleLength += allowed;
      }
      if (allowed < value.length) note('Visible text limit reached; visible text truncated.');
    }
    for (let k = stack.length - 1; k >= 0 && textBudget > 0; k--) {
      const frame = stack[k];
      if (frame.hidden !== hidden) break;
      appendTo(frame, value);
    }
    if (!textBudget && stack.length) note('Total text retention limit reached; element text may be incomplete.');
  }

  function finish(frame, end) {
    if (!frame.element) return;
    frame.element.endOffset = end;
    if (!frame.rawAssigned) frame.element.text = normalize(frame.chunks.join(''));
    if (frame.tag === 'title' && !titleSeen) {
      titleSeen = true;
      title = frame.element.text;
    }
  }

  function closeFrom(index, end, intermediateNote = false) {
    while (stack.length > index) {
      const frame = stack.pop();
      if (intermediateNote && stack.length > index && !OPTIONAL.has(frame.tag)) {
        note('Mismatched end tag; approximated ancestor closure.');
      }
      finish(frame, end);
    }
  }

  function findOpen(tag) {
    // No closing structural HTML ancestors from inside an inert foreign subtree.
    for (let k = stack.length - 1; k >= 0; k--) {
      if (stack[k].tag === tag) return k;
      if (SKIP_DESCENDANTS.has(stack[k].tag)) break;
    }
    return -1;
  }

  function closeOptional(tag, at) {
    if (stack.at(-1)?.suppressChildren) return;
    const head = findOpen('head');
    if (head >= 0 && !HEAD_OK.has(tag) && tag !== 'html' && tag !== 'head') closeFrom(head, at);
    const scope = (targets, boundaries) => {
      for (let k = stack.length - 1; k >= 0; k--) {
        if (targets.has(stack[k].tag)) { closeFrom(k, at); return; }
        if (boundaries.has(stack[k].tag)) return;
      }
    };
    if (BLOCK.has(tag)) scope(new Set(['p']), new Set(['table', 'html', 'body', 'button']));
    if (tag === 'li') scope(new Set(['li']), new Set(['ul', 'ol', 'menu', 'html', 'body']));
    if (tag === 'dt' || tag === 'dd') scope(new Set(['dt', 'dd']), new Set(['dl', 'html', 'body']));
    if (tag === 'option' || tag === 'optgroup') scope(new Set(['option']), new Set(['select', 'datalist']));
    if (tag === 'optgroup') scope(new Set(['optgroup']), new Set(['select']));
    if (tag === 'tr') scope(new Set(['tr']), new Set(['table', 'tbody', 'thead', 'tfoot']));
    if (tag === 'td' || tag === 'th') scope(new Set(['td', 'th']), new Set(['tr', 'table']));
    if (HEADING.has(tag) && HEADING.has(stack.at(-1)?.tag)) closeFrom(stack.length - 1, at);
  }

  while (pos < html.length) {
    const top = stack.at(-1);
    if (top && (RAW.has(top.tag) || RCDATA.has(top.tag)) && !top.rawAssigned) {
      let closing = top.tag === 'plaintext' ? -1 : rawClosingIndex(html, pos, top.tag);
      // HTML's legacy escaped/double-escaped script tokenizer has extra states
      // that are not modeled here. Do not resume element extraction after a
      // potentially ambiguous closing delimiter.
      if (top.tag === 'script' && closing >= 0) {
        const contentBeforeClose = html.slice(pos, closing);
        const legacyEscape = contentBeforeClose.indexOf('<!--');
        if (legacyEscape >= 0 && /<script(?:[\t\n\f\r />]|$)/i.test(contentBeforeClose.slice(legacyEscape + 4))) {
          note('Complex legacy script escaping not interpreted; remaining source treated as raw text.');
          closing = -1;
        }
      }
      const end = closing < 0 ? html.length : closing;
      const content = html.slice(pos, end);
      // Script data is deliberately retained verbatim, unlike ordinary HTML
      // text or RCDATA. Never interpret scripts as executable code.
      if (top.element) {
        const allowed = Math.max(0, Math.min(content.length, HTML_LIMITS.rawTextChars, textBudget));
        const raw = content.slice(0, allowed);
        top.element.text = RCDATA.has(top.tag) ? normalize(decodeHtmlReferences(raw)) : raw;
        textBudget -= allowed;
        if (allowed < content.length) note('Raw text limit reached; some raw text truncated.');
      }
      top.rawAssigned = true;
      pos = end;
      if (closing < 0) {
        if (top.tag !== 'plaintext') note('Unterminated raw-text element; remaining source treated as text.');
        break;
      }
      continue;
    }

    if (html[pos] !== '<') {
      let next = html.indexOf('<', pos);
      if (next < 0) next = html.length;
      appendText(decodeHtmlReferences(html.slice(pos, next)));
      pos = next;
      continue;
    }

    const at = pos;
    if (html.startsWith('<!--', pos)) {
      // Search both valid closers in a single forward scan; do not search
      // the entire remaining document for each comment's alternative closer.
      let end = pos + 4;
      while ((end = html.indexOf('--', end)) >= 0) {
        if (html[end + 2] === '>' || (html[end + 2] === '!' && html[end + 3] === '>')) break;
        end++;
      }
      if (end < 0) { note('Unterminated comment; omitted remainder.'); break; }
      pos = end + (html[end + 2] === '!' ? 4 : 3);
      continue;
    }

    if (html.startsWith('<![CDATA[', pos)) {
      const end = html.indexOf(']]>', pos + 9);
      if (end < 0) { note('Unterminated declaration; omitted remainder.'); break; }
      pos = end + 3;
      continue;
    }

    if (html.startsWith('<!', pos) || html.startsWith('<?', pos)) {
      pos = scanMarkupEnd(html, pos + 2);
      continue;
    }

    if (html.startsWith('</', pos)) {
      const name = readTagName(html, pos + 2);
      if (!name) {
        // Incomplete end tag has no opening tag semantics.
        appendText('<');
        pos++;
        continue;
      }
      pos = scanMarkupEnd(html, name.end);
      if (!name.tag) { note('Malformed end tag; ignored.'); continue; }
      const index = findOpen(name.tag);
      if (index >= 0) {
        closeFrom(index, pos, true);
        if (BLOCK.has(name.tag)) appendText(' ');
      } else if (!VOID.has(name.tag)) {
        note('Unmatched end tag; ignored.');
      }
      continue;
    }

    const token = startToken(html, pos, note);
    if (!token) { appendText('<'); pos++; continue; }
    pos = Math.max(pos + 1, token.end);
    if (token.invalid) continue;

    closeOptional(token.tag, at);
    if (BLOCK.has(token.tag)) appendText(' ');
    const inheritedSuppression = Boolean(stack.at(-1)?.suppressChildren);
    const hidden = Boolean(stack.at(-1)?.hidden) || NON_VISIBLE.has(token.tag) || Object.hasOwn(token.attrs, 'hidden');
    // Inert is an interaction/accessibility state, not visual concealment.
    const inert = Boolean(stack.at(-1)?.inert) || Object.hasOwn(token.attrs, 'inert');
    const elementIndex = inheritedSuppression ? null : elements.length;
    let element = null;
    if (!inheritedSuppression) {
      if (elements.length >= HTML_LIMITS.elements) { note('Element limit reached; remaining source omitted.'); break; }
      element = {
        tag: token.tag, attrs: token.attrs, text: '', offset: at, endOffset: pos,
        parentIndex: stack.at(-1)?.elementIndex ?? null, hidden, inert,
      };
      elements.push(element);
    }
    if (VOID.has(token.tag)) continue;
    const foreign = Boolean(stack.at(-1)?.foreign) || token.tag === 'svg' || token.tag === 'math';
    if (token.selfClosing && foreign) continue;
    if (token.selfClosing) note('Self-closing marker on an HTML non-void element ignored.');
    if (stack.length >= HTML_LIMITS.depth) {
      note('Nesting depth limit reached; remaining source omitted.');
      break;
    }
    stack.push({
      element, elementIndex, tag: token.tag, hidden, inert, foreign,
      suppressChildren: inheritedSuppression || SKIP_DESCENDANTS.has(token.tag),
      chunks: [], length: 0, rawAssigned: false,
    });
  }
  if (stack.some(frame => !OPTIONAL.has(frame.tag))) note('Some elements were not explicitly closed; source nesting approximated.');
  closeFrom(0, Math.min(pos, html.length));
  return { elements, title, visibleText: normalize(visibleChunks.join('')), diagnostics };
}
