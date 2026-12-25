/*
 * Voss Site Audit — evidence-bound search readiness.
 * Read-only offline rules; this module never fetches URLs or renders a page.
 * Primary references (consult current provider documentation for policy changes):
 * https://developers.google.com/search/docs/appearance/title-link
 * https://developers.google.com/search/docs/appearance/snippet
 * https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
 * https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
 * https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data
 * https://developers.google.com/search/docs/fundamentals/how-search-works
 */
const SEO = 'seo';
const ANSWERS = 'geo-aeo';

const finding = (id, category, status, severity, message, evidence, recommendation) =>
  ({ id, category, status, severity, message, evidence, recommendation });

const str = (value) => typeof value === 'string' ? value : '';
const clean = (value) => str(value).trim();
const lower = (value) => clean(value).toLowerCase();
const attrs = (element) => element?.attrs && typeof element.attrs === 'object' ? element.attrs : {};
const attr = (element, key) => Object.hasOwn(attrs(element), key) ? attrs(element)[key] : undefined;
const byTag = (elements, tag) => elements.filter((element) => element?.tag === tag);
const byMeta = (elements, name) => byTag(elements, 'meta').filter((element) => lower(attr(element, 'name')) === name);
const relHas = (element, name) => lower(attr(element, 'rel')).split(/\s+/u).includes(name);

function absoluteHttp(value) {
  const raw = clean(value);
  if (!raw || /[\x00-\x20\x7f]/u.test(raw) || !/^https?:\/\//iu.test(raw)) return null;
  try {
    const url = new URL(raw);
    return /^https?:$/u.test(url.protocol) && url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function resolveHttp(value, base) {
  const raw = clean(value);
  // Control characters, backslashes, credentials and unsupported protocols are
  // deliberately refused rather than silently normalized by the URL parser.
  if (!raw || /[\x00-\x1f\x7f\\]/u.test(raw)) return null;
  if (/^[a-z][a-z0-9+.-]*:/iu.test(raw)) return absoluteHttp(raw);
  if (!base) return null;
  try {
    const url = new URL(raw, base);
    return /^https?:$/u.test(url.protocol) && url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function headersNamed(input, target) {
  const headers = input?.headers;
  if (!headers || typeof headers !== 'object') return { values: [], possiblyCoalesced: false };
  if (typeof headers.get === 'function') {
    // WHATWG Headers can coalesce multiple fields. Scope evaluation is
    // conservative in that case; no raw header contents appear in findings.
    const value = headers.get(target);
    return { values: typeof value === 'string' ? [value] : [], possiblyCoalesced: true };
  }
  const values = [];
  let possiblyCoalesced = false;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (typeof value === 'string') possiblyCoalesced = true;
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (typeof entry === 'string') values.push(entry);
    }
  }
  return { values, possiblyCoalesced };
}

const ARG_DIRECTIVES = new Set([
  'max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after',
]);

function hasNoindex(value) {
  return lower(value).split(/[,\s]+/u).some((token) => token === 'noindex' || token === 'none');
}

// Multiple X-Robots-Tag fields may be scoped to named user agents. A scope
// persists within one field. Colon-bearing argument directives are not
// mistaken for crawler names. We report observations, not crawler emulation.
function headerRestrictions(values, possiblyCoalesced) {
  const restrictions = { general: 0, googlebot: 0, other: 0, ambiguous: 0 };
  for (const value of values) {
    let scope = 'general';
    for (let part of str(value).split(',')) {
      part = part.trim();
      if (!part) continue;
      const prefix = /^([a-z][a-z0-9_-]*)\s*:\s*(.*)$/iu.exec(part);
      if (prefix) {
        const name = lower(prefix[1]);
        if (ARG_DIRECTIVES.has(name)) continue;
        scope = name === 'googlebot' ? 'googlebot' : 'other';
        part = prefix[2];
      }
      if (hasNoindex(part)) {
        // A scalar header can contain distinct fields already coalesced by a
        // transport. An unprefixed directive after a scoped field could be
        // continuation of that field or a separate generic declaration.
        if (possiblyCoalesced && !prefix && scope !== 'general') restrictions.ambiguous++;
        else restrictions[scope]++;
      }
    }
  }
  return restrictions;
}

function canonicalCheck(elements, input, bounded) {
  const links = byTag(elements, 'link').filter((element) => relHas(element, 'canonical'));
  const count = links.length;
  if (!count) {
    return finding('canonical', SEO, bounded ? 'unverified' : 'not_applicable', 'low',
      'No HTML canonical declaration was observed.',
      'Canonical link count: 0.',
      'For duplicate or alternate URLs, choose and declare the preferred canonical URL; absence alone does not prove an indexing defect. HTTP Link headers and provider-selected canonicals are not evaluated.');
  }
  if (count > 1) {
    return finding('canonical', SEO, 'unverified', 'medium',
      'Multiple HTML canonical declarations were observed.',
      'Canonical link count: ' + count + '.',
      'Review duplicate or conflicting declarations and consolidate to one intended canonical. No canonical destination was fetched.');
  }
  const href = clean(attr(links[0], 'href'));
  if (!href || /[\x00-\x1f\x7f\\]/u.test(href)) {
    return finding('canonical', SEO, 'fail', 'medium',
      'The HTML canonical declaration has an empty or unsafe reference.',
      'One canonical declaration; no usable HTTP(S) reference.',
      'Use a valid preferred HTTP(S) URL without credentials or control characters.');
  }

  const documentUrl = absoluteHttp(input?.url);
  const baseElements = byTag(elements, 'base').filter((element) => attr(element, 'href') !== undefined);
  let documentBase = documentUrl;
  if (baseElements.length) {
    documentBase = resolveHttp(attr(baseElements[0], 'href'), documentUrl);
    if (!documentBase && clean(attr(baseElements[0], 'href')) === '') documentBase = documentUrl;
  }
  const explicitScheme = /^[a-z][a-z0-9+.-]*:/iu.test(href);
  if (!explicitScheme && !documentBase) {
    return finding('canonical', SEO, 'unverified', 'low',
      'The relative canonical cannot be resolved from the supplied document context.',
      'One relative canonical; no usable base URL.',
      'Provide the actual page URL and review any HTML base declaration, or use an absolute canonical. No destination was fetched.');
  }
  const canonical = resolveHttp(href, documentBase);
  if (!canonical || canonical.hash) {
    return finding('canonical', SEO, 'fail', 'medium',
      'The HTML canonical is not a usable fragment-free HTTP(S) reference.',
      'One invalid, credential-bearing, unsupported, or fragment-bearing canonical.',
      'Declare the intended absolute HTTP(S) canonical without credentials or fragments. No destination was fetched.');
  }
  if (!documentUrl) {
    return finding('canonical', SEO, 'unverified', 'info',
      'A syntactically usable HTML canonical exists, but the audited page URL is unknown.',
      'One valid HTTP(S) reference; no page URL for comparison.',
      'Provide the audited page URL to compare static declarations. Verify the intended canonical separately.');
  }
  // The input boundary intentionally omits URL query data from report context.
  // Compare only known components when it reports an omitted query; a matching
  // stripped URL cannot establish exact canonical equivalence.
  if (input.urlHadQuery === true && canonical.origin === documentUrl.origin
      && canonical.pathname === documentUrl.pathname) {
    return finding('canonical', SEO, 'unverified', 'low',
      'The declared canonical matches the available origin and path, but exact URL equivalence is unverified.',
      'One matching origin/path; the audited page query was omitted.',
      'Confirm the intended canonical, including query parameter handling, separately. No destination was fetched and query values are not reported.');
  }
  if (canonical.origin !== documentUrl.origin || canonical.href !== documentUrl.href) {
    return finding('canonical', SEO, 'unverified', 'medium',
      canonical.origin !== documentUrl.origin
        ? 'The declared canonical points to a different origin.'
        : 'The declared canonical differs from the audited page URL.',
      canonical.origin !== documentUrl.origin ? 'One cross-origin canonical reference.'
        : 'One same-origin reference differing from the supplied URL.',
      'Confirm that the alternate URL is intentional (including migrations or duplicate content). Verify its availability, index eligibility and canonical consistency separately. This is not automatically an error; no destination was fetched.');
  }
  return finding('canonical', SEO, bounded ? 'unverified' : 'pass', 'info',
    bounded ? 'A matching HTML canonical was observed, but parser diagnostics prevent confirming completeness.'
      : 'The single HTML canonical matches the supplied page URL.',
    'One matching HTTP(S) reference.',
    'Keep the preferred declaration consistent with routing and indexing policy. This does not verify provider-selected canonicals or destination health.');
}

export function checkSearch({ input = {}, parsed = {} } = {}) {
  const elements = Array.isArray(parsed.elements) ? parsed.elements : [];
  const diagnostics = Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [];
  // Parsing is approximate, so a missing signal must not become a confident
  // failure when the parser itself reports that its view may be incomplete.
  const bounded = diagnostics.length > 0;
  const missing = bounded ? 'unverified' : 'fail';
  const results = [];

  const titles = byTag(elements, 'title');
  const titleCount = titles.length || (clean(parsed.title) ? 1 : 0);
  const validTitle = clean(parsed.title) || (titles.length === 1 ? clean(titles[0].text) : '');
  if (titleCount === 1 && validTitle) {
    results.push(finding('title', SEO, bounded ? 'unverified' : 'pass', 'info',
      bounded ? 'One nonempty static title was observed; parser diagnostics prevent confirming uniqueness.'
        : 'One nonempty static title was observed.',
      'Title tag count: 1; title text present.',
      'Keep each page title descriptive and distinct. Search engines may choose different title links.'));
  } else {
    results.push(finding('title', SEO, titleCount > 1 ? 'fail' : missing, 'medium',
      titleCount > 1 ? 'Multiple title elements were observed.' : 'No usable static title was observed.',
      'Title tag count: ' + titleCount + '.',
      'Provide one meaningful page title and review document structure. Rendered title behavior is not tested.'));
  }

  const descriptions = byMeta(elements, 'description');
  const descriptionCount = descriptions.length;
  const nonemptyDescriptions = descriptions.filter((element) => clean(attr(element, 'content'))).length;
  const descriptionOk = descriptionCount === 1 && nonemptyDescriptions === 1;
  results.push(finding('meta-description', SEO,
    descriptionOk ? bounded ? 'unverified' : 'pass' : descriptionCount > 1 ? 'fail' : missing,
    descriptionOk ? 'info' : 'low',
    descriptionOk ? bounded ? 'One nonempty static meta description was observed; parser diagnostics prevent confirming uniqueness.'
      : 'One nonempty static meta description was observed.'
      : descriptionCount > 1 ? 'Multiple static meta descriptions were observed.'
        : 'No usable static meta description was observed.',
    'Description declarations: ' + descriptionCount + '; nonempty: ' + nonemptyDescriptions + '.',
    'Use a concise, accurate, distinct description where helpful. A declaration is not a guarantee of a displayed search snippet.'));

  results.push(canonicalCheck(elements, input, bounded));

  const metaRestrictions = { general: 0, googlebot: 0, other: 0 };
  const generalTags = byMeta(elements, 'robots');
  const googleTags = byMeta(elements, 'googlebot');
  for (const element of byTag(elements, 'meta')) {
    const name = lower(attr(element, 'name'));
    if (!hasNoindex(attr(element, 'content'))) continue;
    if (name === 'robots') metaRestrictions.general++;
    else if (name === 'googlebot') metaRestrictions.googlebot++;
    // Other bot-specific restrictions must not imply general exclusion.
    else if (/(?:bot|crawler|spider|slurp)/u.test(name)) metaRestrictions.other++;
  }
  const hasLiveHeaders = input.mode === 'url' && Number.isInteger(input.status);
  const { values: headerValues, possiblyCoalesced } = hasLiveHeaders
    ? headersNamed(input, 'x-robots-tag') : { values: [], possiblyCoalesced: false };
  const robotsHeaderUnavailable = hasLiveHeaders && Array.isArray(input.headerUnavailable)
    && input.headerUnavailable.some((name) => lower(name) === 'x-robots-tag');
  const headersRestrictions = headerRestrictions(headerValues, possiblyCoalesced);
  const general = metaRestrictions.general + headersRestrictions.general;
  const googlebot = metaRestrictions.googlebot + headersRestrictions.googlebot;
  const other = metaRestrictions.other + headersRestrictions.other;
  const ambiguous = headersRestrictions.ambiguous;
  const restricted = general + googlebot + other + ambiguous > 0;
  const robotsEvidence = 'General noindex/none signals: ' + general
    + '; Googlebot-scoped: ' + googlebot + '; other scoped: ' + other
    + '; ambiguous scope: ' + ambiguous
    + '; examined X-Robots-Tag values: ' + headerValues.length + '.';
  results.push(finding('index-directives', SEO,
    restricted || bounded || robotsHeaderUnavailable ? 'unverified' : 'pass',
    restricted ? 'medium' : 'info',
    general ? 'A general noindex/none declaration was observed.'
      : googlebot ? 'A Googlebot-scoped noindex/none declaration was observed.'
        : other ? 'A crawler-scoped noindex/none declaration was observed.'
          : ambiguous ? 'A noindex/none token was observed, but its scope is uncertain in coalesced header evidence.'
            : robotsHeaderUnavailable ? 'No restriction was observed in retained evidence; an X-Robots-Tag value was unavailable.'
            : 'No general or recognized crawler-scoped noindex/none declaration was observed in the inspected evidence.',
    robotsEvidence + (robotsHeaderUnavailable ? ' X-Robots-Tag evidence was incomplete.' : '')
      + (ambiguous ? ' Separate original fields could not be distinguished.' : '')
      + (!hasLiveHeaders ? ' Live response headers were not verified.' : ''),
    restricted
      ? 'Confirm whether the restriction is intentional for the relevant crawler. Preserve private or intentionally excluded pages. A crawler must retrieve the declaration to act on it; this is not evidence of actual indexing.'
      : 'Check the live final response and applicable crawl policy when evaluating index eligibility. Absence in this evidence does not prove crawl access, index eligibility or actual indexing.'));
  const emptyRobots = [...generalTags, ...googleTags].filter((element) => !clean(attr(element, 'content'))).length;
  if (emptyRobots) {
    results.push(finding('empty-robots-declaration', SEO, 'unverified', 'low',
      'Empty general or Googlebot-specific robots meta declarations were observed.',
      'Empty recognized robots declarations: ' + emptyRobots + '.',
      'Confirm intended crawler behavior and remove or correct unintended empty tags. An empty declaration is not itself evidence of exclusion.'));
  }

  const htmlElements = byTag(elements, 'html');
  const lang = htmlElements.length === 1 ? clean(attr(htmlElements[0], 'lang')) : '';
  results.push(finding('document-language', SEO,
    htmlElements.length === 1 && lang && !bounded ? 'pass' : bounded || htmlElements.length > 1 ? 'unverified' : 'fail',
    htmlElements.length === 1 && lang ? 'info' : 'low',
    htmlElements.length === 1 && lang ? bounded
      ? 'A nonempty document language declaration was observed; parser diagnostics prevent confirming completeness.'
      : 'A nonempty document language declaration was observed.'
      : 'No unambiguous nonempty document language declaration was observed in the static source.',
    'HTML root tags: ' + htmlElements.length + '; language declaration present: ' + (lang ? 'yes' : 'no') + '.',
    'Declare the actual document language using an appropriate language tag. Tag validity and agreement with page language need separate review.'));

  const headings = elements.filter((element) => /^h[1-6]$/u.test(str(element?.tag)) && !element.hidden);
  const informativeHeadings = headings.filter((element) => clean(element.text));
  const primaryHeadings = informativeHeadings.filter((element) => element.tag === 'h1');
  results.push(finding('content-headings', SEO,
    informativeHeadings.length ? 'pass' : bounded ? 'unverified' : 'fail',
    informativeHeadings.length ? 'info' : 'low',
    informativeHeadings.length ? 'Nonempty headings were observed in the parsed HTML.'
      : 'No nonempty content heading was observed in the parsed HTML.',
    'Headings with text: ' + informativeHeadings.length + '; H1 headings with text: ' + primaryHeadings.length + '.',
    'Use useful descriptive headings and a coherent hierarchy. No fixed H1 count, rendered hierarchy, accessibility conformance or ranking is inferred.'));

  const ld = byTag(elements, 'script').filter((element) => lower(attr(element, 'type')) === 'application/ld+json');
  let jsonSyntaxFailures = 0;
  let invalidRoot = 0;
  let nonemptyNodes = 0;
  for (const element of ld) {
    try {
      const json = JSON.parse(str(element.text));
      const nodes = Array.isArray(json) ? json : [json];
      if (!nodes.length || nodes.some((node) => !node || typeof node !== 'object' || Array.isArray(node))) {
        invalidRoot++;
      } else {
        nonemptyNodes += nodes.filter((node) => Object.keys(node).length > 0).length;
      }
    } catch {
      jsonSyntaxFailures++;
    }
  }
  if (!ld.length) {
    results.push(finding('json-ld', SEO, bounded ? 'unverified' : 'not_applicable', 'info',
      'No JSON-LD script was observed.',
      'JSON-LD script count: 0.',
      'Add relevant, truthful structured data only where appropriate. Other formats such as Microdata or RDFa are not evaluated.'));
  } else {
    const malformed = jsonSyntaxFailures > 0 || invalidRoot > 0;
    const empty = !malformed && nonemptyNodes === 0;
    results.push(finding('json-ld', SEO,
      bounded ? 'unverified' : malformed || empty ? 'fail' : 'pass',
      malformed ? 'medium' : empty ? 'low' : 'info',
      bounded ? 'JSON-LD evidence is incomplete because of parser diagnostics; full source syntax and completeness remain unverified.'
        : malformed ? 'One or more JSON-LD scripts have invalid JSON or an unsupported root shape.'
          : empty ? 'JSON-LD scripts parse but contain no nonempty root objects.'
            : 'JSON-LD scripts parse with basic object or array-of-objects root shapes.',
      'JSON-LD scripts: ' + ld.length + '; JSON parse failures: ' + jsonSyntaxFailures
        + '; unsupported root shapes: ' + invalidRoot + '; nonempty root objects: ' + nonemptyNodes + '.',
      'Validate vocabulary, expected types and fields, actual visible-content agreement, eligibility and provider requirements separately. Remote contexts are not resolved; JSON syntax is not schema validity or a rich-result guarantee.'));
  }

  const blocks = elements.filter((element) => /^(?:p|li|dd|dt|td|th|blockquote)$/u.test(str(element?.tag)) && !element.hidden && clean(element.text));
  const hasStructure = informativeHeadings.length > 0 && blocks.length > 0 && Boolean(clean(parsed.visibleText));
  results.push(finding('answer-structure', ANSWERS,
    hasStructure ? 'pass' : 'unverified', hasStructure ? 'info' : 'low',
    hasStructure ? 'The parsed source contains headings and nonempty content blocks.'
      : 'A heading-and-content structure could not be confirmed from the parsed source.',
    'Headings with text: ' + informativeHeadings.length + '; content blocks with text: ' + blocks.length + '.',
    'Provide clear, direct, accurate answers with context and useful sources. This structural heuristic does not measure answer quality, semantic relevance, rendered visibility, provider selection or AI citation probability.'));

  const unverified = [
    ['crawl-access', SEO, 'Crawler access and robots.txt policy were not evaluated.',
      'No crawler impersonation, robots.txt retrieval, or provider inspection was performed.',
      'Verify the intended crawler policy, live response and crawl observations separately.'],
    ['sitemap', SEO, 'Sitemap coverage and discovered URLs were not evaluated.',
      'The auditor did not retrieve or validate sitemap resources.',
      'Check actual sitemap contents and applicable provider discovery separately.'],
    ['index-state', SEO, 'Actual indexing and search visibility remain unknown.',
      'No provider index, impressions, clicks or ranking data was inspected.',
      'Use authorized provider evidence for actual indexing and visibility; static checks are not ranking predictions.'],
    ['ai-citations', ANSWERS, 'Actual AI answer visibility and citations remain unknown.',
      'No AI answer or provider citation evidence was inspected.',
      'Use dated, authorized provider observations of specific answers; structural checks do not guarantee inclusion or citations.'],
    ['llms-txt', ANSWERS, 'Optional llms.txt convention was not evaluated.',
      'No llms.txt request or document was supplied.',
      'Consider the convention only where useful. Its absence is not a general indexing failure or evidence of reduced AI visibility.'],
  ];
  for (const [id, category, message, evidence, recommendation] of unverified) {
    results.push(finding(id, category, 'unverified', 'info', message, evidence, recommendation));
  }

  return results;
}
