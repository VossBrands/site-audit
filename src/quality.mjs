// Static source/response heuristics. No renderer, CSS cascade, computed
// accessibility tree, resource requests, or measurement of browser metrics.
// Never copy attribute values, source text, URLs or response headers into findings.

const RESOURCE_ATTRS = new Map([
  ['script', ['src']], ['img', ['src']], ['iframe', ['src']],
  ['frame', ['src']], ['audio', ['src']], ['video', ['src', 'poster']],
  ['source', ['src']], ['track', ['src']], ['object', ['data']],
  ['embed', ['src']], ['input', ['src']],
]);
const RESOURCE_LINK_RELS = new Set([
  'stylesheet', 'icon', 'apple-touch-icon', 'preload', 'modulepreload', 'prefetch', 'manifest',
]);
const CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea']);
const own = (obj, key) => obj != null && Object.hasOwn(obj, key);
const attr = (element, name) => own(element?.attrs, name) && typeof element.attrs[name] === 'string'
  ? element.attrs[name] : '';
const hasAttr = (element, name) => own(element?.attrs, name);
const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;
const words = (value) => value.trim().split(/\s+/).filter(Boolean);

function finding(id, category, status, severity, message, evidence, recommendation) {
  return {id, category, status, severity, message, evidence, recommendation};
}

function parentOf(element, index) {
  const parent = element?.parentIndex;
  // Enforce a strictly decreasing ancestry index, even on malformed fixtures.
  return Number.isInteger(parent) && parent >= 0 && parent < index ? parent : -1;
}

function inspectAccessibility(elements, incomplete) {
  const findings = [];
  const idGroups = new Map();
  const labelGroups = new Map();
  const hidden = new Array(elements.length).fill(false);
  const parent = new Array(elements.length).fill(-1);
  const nearestLabel = new Array(elements.length).fill(-1);
  const imageAltBelow = new Array(elements.length).fill(false);
  const ambiguousTextBelow = new Array(elements.length).fill(false);

  // Each ancestry edge is visited at most twice. No recursive tree walk.
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    parent[i] = parentOf(el, i);
    const p = parent[i];
    hidden[i] = !!el.hidden || !!el.inert || hasAttr(el, 'hidden') || hasAttr(el, 'inert')
      || attr(el, 'aria-hidden').trim().toLowerCase() === 'true'
      || (p >= 0 && hidden[p]);
    nearestLabel[i] = p < 0 ? -1 : elements[p].tag === 'label' ? p : nearestLabel[p];

    const id = attr(el, 'id');
    if (id) {
      const list = idGroups.get(id) ?? [];
      list.push(i);
      idGroups.set(id, list);
    }
    if (el.tag === 'label' && hasAttr(el, 'for') && attr(el, 'for')) {
      const key = attr(el, 'for');
      const list = labelGroups.get(key) ?? [];
      list.push(i);
      labelGroups.set(key, list);
    }
  }

  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    const p = parent[i];
    if (p < 0) continue;
    if (!hidden[i] && ((el.tag === 'img' && nonblank(attr(el, 'alt'))) || imageAltBelow[i])) {
      imageAltBelow[p] = true;
    }
    // Parser text aggregates descendants. A hidden child's contribution cannot
    // be reliably subtracted from that summary; do not trust ambiguous text.
    if ((hidden[i] && nonblank(el.text)) || ambiguousTextBelow[i]) {
      ambiguousTextBelow[p] = true;
    }
  }

  const visibleImages = elements.filter((el, i) => el.tag === 'img' && !hidden[i]);
  const missingAlt = visibleImages.filter((el) => !hasAttr(el, 'alt')).length;
  const emptyAlt = visibleImages.filter((el) => hasAttr(el, 'alt') && !nonblank(attr(el, 'alt'))).length;
  if (!visibleImages.length) {
    findings.push(finding('a11y-img-alt', 'accessibility', incomplete ? 'unverified' : 'not_applicable', 'info',
      'No statically visible image elements were observed.',
      'Images inspected: 0.', 'Check rendered and dynamically inserted images separately.'));
  } else {
    findings.push(finding('a11y-img-alt', 'accessibility', missingAlt ? 'fail' : incomplete ? 'unverified' : 'pass', missingAlt ? 'medium' : 'info',
      missingAlt ? 'Some image elements omit the alt attribute.' : 'Inspected image elements have an explicit alt attribute.',
      `Images inspected: ${visibleImages.length}; missing alt: ${missingAlt}; empty or whitespace alt: ${emptyAlt}.`,
      'Provide meaningful alternatives for informative images and empty alt for genuinely decorative images; verify purpose and context manually.'));
  }

  const repeats = [...idGroups.values()].filter((indices) => indices.length > 1);
  const duplicateElements = repeats.reduce((total, ids) => total + ids.length, 0);
  findings.push(finding('a11y-duplicate-id', 'accessibility', repeats.length ? 'fail' : incomplete ? 'unverified' : elements.length ? 'pass' : 'not_applicable',
    repeats.length ? 'medium' : 'info',
    repeats.length ? 'Repeated nonempty ID values were observed.' : elements.length ? 'No repeated nonempty ID values were observed in the parsed source.' : 'No parsed elements were available for ID comparison.',
    `Repeated ID groups: ${repeats.length}; elements in those groups: ${duplicateElements}.`,
    'Keep IDs unique and update any dependent label or ARIA references; confirm the rendered document as well.'));

  function hasTextCue(index) {
    const el = elements[index];
    return (!ambiguousTextBelow[index] && nonblank(el?.text))
      || nonblank(attr(el, 'aria-label')) || imageAltBelow[index];
  }

  function hasReferenceCue(el) {
    const refs = words(attr(el, 'aria-labelledby'));
    if (!refs.length || refs.length > 256) return false;
    // A static cue, not an implementation of accessible-name computation.
    return refs.some((value) => {
      const matches = idGroups.get(value);
      return matches?.length === 1 && hasTextCue(matches[0]);
    });
  }

  function hasLabelCue(el, index) {
    const id = attr(el, 'id');
    const uniqueId = id && idGroups.get(id)?.length === 1;
    const explicit = uniqueId ? labelGroups.get(id) ?? [] : [];
    if (explicit.some((label) => !hidden[label] && hasTextCue(label))) return true;
    const wrapper = nearestLabel[index];
    if (wrapper >= 0 && !hidden[wrapper]) {
      const wrapperFor = attr(elements[wrapper], 'for');
      if ((!hasAttr(elements[wrapper], 'for') || (uniqueId && wrapperFor === id))
        && hasTextCue(wrapper)) return true;
    }
    return false;
  }

  function observedNamingCue(el, index) {
    if (nonblank(attr(el, 'aria-label')) || hasReferenceCue(el) || nonblank(attr(el, 'title'))) {
      return true;
    }
    if (el.tag === 'button') return hasTextCue(index) || hasLabelCue(el, index);
    if (el.tag === 'input') {
      const type = attr(el, 'type').trim().toLowerCase();
      if (type === 'image' && nonblank(attr(el, 'alt'))) return true;
      if (['button', 'submit', 'reset'].includes(type) && nonblank(attr(el, 'value'))) return true;
      // Submit/reset inputs without an explicit value can get a browser default.
      if (['submit', 'reset'].includes(type) && !hasAttr(el, 'value')) return true;
    }
    return hasLabelCue(el, index);
  }

  let controls = 0;
  let cues = 0;
  for (let index = 0; index < elements.length; index++) {
    const el = elements[index];
    if (!CONTROL_TAGS.has(el.tag) || hidden[index]
      || (el.tag === 'input' && attr(el, 'type').trim().toLowerCase() === 'hidden')) continue;
    controls++;
    if (observedNamingCue(el, index)) cues++;
  }
  const ambiguous = controls - cues;
  findings.push(finding('a11y-control-name-cues', 'accessibility',
    incomplete || ambiguous ? 'unverified' : !controls ? 'not_applicable' : 'pass',
    ambiguous ? 'medium' : 'info',
    !controls ? 'No statically visible native controls were observed.'
      : ambiguous ? 'Some controls lack a recognized static naming cue; their accessible names are unverified.'
        : 'Inspected native controls have a recognized static naming cue.',
    `Native controls inspected: ${controls}; with a cue: ${cues}; without a recognized cue: ${ambiguous}.`,
    'Use visible associated labels or an appropriate accessible name and inspect the computed accessibility tree; placeholder text alone is not a reliable label.'));

  findings.push(finding('a11y-rendered-coverage', 'accessibility', 'unverified', 'info',
    'Rendered accessibility was not evaluated.',
    'No computed accessibility tree, keyboard interaction, contrast, CSS visibility, or assistive technology testing.',
    'Run a browser-based accessibility review and manual keyboard and assistive-technology checks; these static observations do not establish WCAG conformance.'));
  return findings;
}

function documentScheme(input) {
  try {
    const protocol = new URL(input?.url).protocol;
    return protocol === 'https:' || protocol === 'http:' ? protocol : null;
  } catch {
    return null;
  }
}

function explicitlyHttp(value) {
  // Browser URL parsing strips ASCII tabs and line breaks. Detect an explicit
  // HTTP scheme (including forms without //); do not claim actual requests.
  return /^http:/i.test(value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, ''));
}

function inspectUrlReferences(input, elements, incomplete) {
  const protocol = documentScheme(input);
  if (!protocol || protocol !== 'https:') {
    const status = protocol === 'http:' ? 'not_applicable' : 'unverified';
    const why = protocol === 'http:' ? 'The supplied document context is HTTP, not HTTPS.' : 'No usable HTTP(S) document context was supplied.';
    return [
      finding('security-insecure-resource-reference', 'security', status, 'info',
        'HTTPS mixed-resource reference check is not established.', why, 'Supply an HTTPS document context and review resource requests in a browser.'),
      finding('security-insecure-form-action', 'security', status, 'info',
        'HTTPS-to-HTTP form action check is not established.', why, 'Use HTTPS for form submissions and review actual submission behavior.'),
    ];
  }
  let resourceCount = 0;
  let insecureResources = 0;
  let forms = 0;
  let insecureForms = 0;
  for (const el of elements) {
    let candidateAttrs = RESOURCE_ATTRS.get(el.tag) ?? [];
    if (el.tag === 'input' && attr(el, 'type').trim().toLowerCase() !== 'image') candidateAttrs = [];
    if (el.tag === 'link' && words(attr(el, 'rel').toLowerCase()).some((rel) => RESOURCE_LINK_RELS.has(rel))) {
      candidateAttrs = ['href'];
    }
    for (const name of candidateAttrs) {
      const value = attr(el, name);
      if (!nonblank(value)) continue;
      resourceCount++;
      if (explicitlyHttp(value)) insecureResources++;
    }
    if (el.tag === 'form' && nonblank(attr(el, 'action'))) {
      forms++;
      if (explicitlyHttp(attr(el, 'action'))) insecureForms++;
    }
    if ((el.tag === 'button' || el.tag === 'input') && nonblank(attr(el, 'formaction'))) {
      forms++;
      if (explicitlyHttp(attr(el, 'formaction'))) insecureForms++;
    }
  }
  return [
    finding('security-insecure-resource-reference', 'security',
      insecureResources ? 'fail' : incomplete ? 'unverified' : resourceCount ? 'pass' : 'not_applicable',
      insecureResources ? 'medium' : 'info',
      insecureResources ? 'Explicit HTTP resource references occur in an HTTPS document context.'
        : resourceCount ? 'No explicit HTTP resource references were observed among inspected static attributes.'
          : 'No recognized nonempty static resource attributes were observed.',
      `Resource attributes inspected: ${resourceCount}; explicit HTTP: ${insecureResources}. No requests were made by this check.`,
      'Use HTTPS resource URLs and verify actual requests in a browser; this check does not resolve base URLs, srcset, CSS, redirects, or dynamically generated references.'),
    finding('security-insecure-form-action', 'security',
      insecureForms ? 'fail' : incomplete ? 'unverified' : forms ? 'pass' : 'not_applicable',
      insecureForms ? 'medium' : 'info',
      insecureForms ? 'Explicit HTTP form action references occur in an HTTPS document context.'
        : forms ? 'No explicit HTTP action reference was observed among inspected form attributes.'
          : 'No recognized nonempty action or formaction attributes were observed.',
      `Action attributes inspected: ${forms}; explicit HTTP: ${insecureForms}. No forms were submitted.`,
      'Keep form submissions on HTTPS and verify actual destinations, including overrides and scripted behavior.'),
  ];
}

function header(input, name) {
  const headers = input?.headers;
  if (!headers || typeof headers !== 'object') return '';
  if (typeof headers.get === 'function') {
    const value = headers.get(name);
    return typeof value === 'string' ? value : '';
  }
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== name) continue;
    const value = headers[key];
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join(', ');
    return '';
  }
  return '';
}

function inspectResponseHeaders(input) {
  const available = input?.mode === 'url' && Number.isInteger(input?.status)
    && input.headers != null && typeof input.headers === 'object';
  const specs = [
    {
      id: 'security-csp-header',
      name: 'Content-Security-Policy',
      observed: (i) => nonblank(header(i, 'content-security-policy')),
      recommendation: 'Review a suitable enforcing policy for the application, test it safely, and verify its effectiveness in a browser. Header presence alone does not prove protection.',
    },
    {
      id: 'security-hsts-header',
      name: 'Strict-Transport-Security',
      observed: (i) => nonblank(header(i, 'strict-transport-security')),
      recommendation: 'For HTTPS deployments, review HSTS policy, including max-age and subdomain scope, before enabling it. Header presence alone does not verify effective policy.',
    },
    {
      id: 'security-nosniff-header',
      name: 'X-Content-Type-Options',
      observed: (i) => nonblank(header(i, 'x-content-type-options')),
      recommendation: 'Review MIME types and the nosniff directive. Header presence alone does not verify the directive or application security.',
    },
  ];
  return specs.map((spec) => {
    const https = documentScheme(input);
    if (!available || (spec.id === 'security-hsts-header' && !https)) {
      return finding(spec.id, 'security', 'unverified', 'info', `${spec.name} response-header presence is unverified.`,
        'No observed response in the required context.', spec.recommendation);
    }
    if (spec.id === 'security-hsts-header' && https !== 'https:') {
      return finding(spec.id, 'security', 'not_applicable', 'info', `${spec.name} presence is not applicable to the HTTP response context.`,
        'The observed context is not HTTPS.', spec.recommendation);
    }
    if (Array.isArray(input.headerUnavailable) && input.headerUnavailable.includes(spec.name.toLowerCase())) {
      return finding(spec.id, 'security', 'unverified', 'info', `${spec.name} response-header presence could not be established.`,
        'Response-header evidence could not safely be retained.', spec.recommendation);
    }
    const present = spec.observed(input);
    return finding(spec.id, 'security', present ? 'pass' : 'fail', present ? 'info' : 'low',
      present ? `${spec.name} header is present in the observed response (policy not validated).`
        : `${spec.name} header was not observed; absence alone is not a confirmed vulnerability.`,
      `Response-header presence: ${present ? 'observed' : 'not observed'}.`, spec.recommendation);
  });
}

function inspectPerformanceAndViewport(elements, incomplete) {
  const viewports = elements.filter((el) => el.tag === 'meta' && attr(el, 'name').trim().toLowerCase() === 'viewport');
  const withContent = viewports.filter((el) => nonblank(attr(el, 'content')));
  let restricted = 0;
  for (const el of withContent) {
    const directives = attr(el, 'content').split(/[;,]/).map((part) => part.trim().toLowerCase());
    if (directives.some((part) => /^user-scalable\s*=\s*(?:no|0)$/.test(part)
      || (() => {
        const match = /^maximum-scale\s*=\s*(\d+(?:\.\d+)?|\.\d+)$/.exec(part);
        return match && Number(match[1]) < 2;
      })())) restricted++;
  }

  return [
    finding('performance-viewport-marker', 'performance', withContent.length ? 'pass' : incomplete ? 'unverified' : 'fail', withContent.length || incomplete ? 'info' : 'low',
      withContent.length ? 'A nonempty viewport declaration was observed.' : 'No nonempty viewport declaration was observed.',
      `Viewport declarations: ${viewports.length}; nonempty declarations: ${withContent.length}.`,
      'Review the viewport declaration for responsive layout needs and test on real screen sizes; this does not measure responsiveness.'),
    finding('a11y-viewport-zoom', 'accessibility', restricted ? 'fail' : incomplete ? 'unverified' : !withContent.length ? 'not_applicable' : 'pass',
      restricted ? 'medium' : 'info',
      restricted ? 'A viewport declaration includes a restrictive zoom directive.' : withContent.length
        ? 'No recognized restrictive zoom directive was observed.' : 'No nonempty viewport declaration was available.',
      `Nonempty declarations: ${withContent.length}; with recognized zoom restriction: ${restricted}.`,
      'Avoid preventing user zoom; verify actual browser behavior and applicable accessibility requirements.'),
    finding('performance-runtime-metrics', 'performance', 'unverified', 'info',
      'Runtime performance was not measured.',
      'No browser trace, field metric, Core Web Vitals, resource timing or load simulation was collected.',
      'Measure actual page behavior with an appropriate browser or field-data process; no performance score is inferred from static HTML.'),
  ];
}

/** Return bounded, redacted static observations. This function performs no I/O. */
export function checkQuality({input = {}, parsed = {}} = {}) {
  if (!Array.isArray(parsed.elements)) throw new TypeError('Parsed elements are required.');
  const elements = parsed.elements;
  const incomplete = Array.isArray(parsed.diagnostics) && parsed.diagnostics.length > 0;
  const withCoverageNote = (findings) => findings.map((item) => incomplete
    ? {...item, evidence: item.evidence + ' Parser diagnostics limit source coverage.'}
    : item);
  return [
    ...withCoverageNote(inspectAccessibility(elements, incomplete)),
    ...withCoverageNote(inspectUrlReferences(input, elements, incomplete)),
    ...inspectResponseHeaders(input),
    ...withCoverageNote(inspectPerformanceAndViewport(elements, incomplete)),
  ];
}
