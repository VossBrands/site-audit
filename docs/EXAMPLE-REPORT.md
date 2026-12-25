# Voss Site Audit

Static evidence report · schema version 1

- Mode: file
- Observed HTTP status: not available

## Summary

- Total findings: 25
- Passed observations: 2
- Failed observations: 7
- Not applicable: 3
- Unverified: 13

## Findings

### a11y-duplicate-id

- Category: accessibility
- Status: fail
- Severity: medium
- Observation: Repeated nonempty ID values were observed.
- Evidence: Repeated ID groups: 1; elements in those groups: 2.
- Recommendation: Keep IDs unique and update any dependent label or ARIA references; confirm the rendered document as well.

### a11y-img-alt

- Category: accessibility
- Status: fail
- Severity: medium
- Observation: Some image elements omit the alt attribute.
- Evidence: Images inspected: 1; missing alt: 1; empty or whitespace alt: 0.
- Recommendation: Provide meaningful alternatives for informative images and empty alt for genuinely decorative images; verify purpose and context manually.

### security-insecure-resource-reference

- Category: security
- Status: fail
- Severity: medium
- Observation: Explicit HTTP resource references occur in an HTTPS document context.
- Evidence: Resource attributes inspected: 1; explicit HTTP: 1. No requests were made by this check.
- Recommendation: Use HTTPS resource URLs and verify actual requests in a browser; this check does not resolve base URLs, srcset, CSS, redirects, or dynamically generated references.

### json-ld

- Category: seo
- Status: fail
- Severity: medium
- Observation: One or more JSON-LD scripts have invalid JSON or an unsupported root shape.
- Evidence: JSON-LD scripts: 1; JSON parse failures: 1; unsupported root shapes: 0; nonempty root objects: 0.
- Recommendation: Validate vocabulary, expected types and fields, actual visible-content agreement, eligibility and provider requirements separately. Remote contexts are not resolved; JSON syntax is not schema validity or a rich-result guarantee.

### title

- Category: seo
- Status: fail
- Severity: medium
- Observation: No usable static title was observed.
- Evidence: Title tag count: 0.
- Recommendation: Provide one meaningful page title and review document structure. Rendered title behavior is not tested.

### performance-viewport-marker

- Category: performance
- Status: fail
- Severity: low
- Observation: No nonempty viewport declaration was observed.
- Evidence: Viewport declarations: 0; nonempty declarations: 0.
- Recommendation: Review the viewport declaration for responsive layout needs and test on real screen sizes; this does not measure responsiveness.

### document-language

- Category: seo
- Status: fail
- Severity: low
- Observation: No unambiguous nonempty document language declaration was observed in the static source.
- Evidence: HTML root tags: 1; language declaration present: no.
- Recommendation: Declare the actual document language using an appropriate language tag. Tag validity and agreement with page language need separate review.

### a11y-control-name-cues

- Category: accessibility
- Status: unverified
- Severity: medium
- Observation: Some controls lack a recognized static naming cue; their accessible names are unverified.
- Evidence: Native controls inspected: 2; with a cue: 0; without a recognized cue: 2.
- Recommendation: Use visible associated labels or an appropriate accessible name and inspect the computed accessibility tree; placeholder text alone is not a reliable label.

### index-directives

- Category: seo
- Status: unverified
- Severity: medium
- Observation: A general noindex/none declaration was observed.
- Evidence: General noindex/none signals: 1; Googlebot-scoped: 0; other scoped: 0; ambiguous scope: 0; examined X-Robots-Tag values: 0. Live response headers were not verified.
- Recommendation: Confirm whether the restriction is intentional for the relevant crawler. Preserve private or intentionally excluded pages. A crawler must retrieve the declaration to act on it; this is not evidence of actual indexing.

### answer-structure

- Category: geo-aeo
- Status: unverified
- Severity: low
- Observation: A heading-and-content structure could not be confirmed from the parsed source.
- Evidence: Headings with text: 1; content blocks with text: 0.
- Recommendation: Provide clear, direct, accurate answers with context and useful sources. This structural heuristic does not measure answer quality, semantic relevance, rendered visibility, provider selection or AI citation probability.

### a11y-rendered-coverage

- Category: accessibility
- Status: unverified
- Severity: info
- Observation: Rendered accessibility was not evaluated.
- Evidence: No computed accessibility tree, keyboard interaction, contrast, CSS visibility, or assistive technology testing.
- Recommendation: Run a browser-based accessibility review and manual keyboard and assistive-technology checks; these static observations do not establish WCAG conformance.

### ai-citations

- Category: geo-aeo
- Status: unverified
- Severity: info
- Observation: Actual AI answer visibility and citations remain unknown.
- Evidence: No AI answer or provider citation evidence was inspected.
- Recommendation: Use dated, authorized provider observations of specific answers; structural checks do not guarantee inclusion or citations.

### llms-txt

- Category: geo-aeo
- Status: unverified
- Severity: info
- Observation: Optional llms.txt convention was not evaluated.
- Evidence: No llms.txt request or document was supplied.
- Recommendation: Consider the convention only where useful. Its absence is not a general indexing failure or evidence of reduced AI visibility.

### performance-runtime-metrics

- Category: performance
- Status: unverified
- Severity: info
- Observation: Runtime performance was not measured.
- Evidence: No browser trace, field metric, Core Web Vitals, resource timing or load simulation was collected.
- Recommendation: Measure actual page behavior with an appropriate browser or field-data process; no performance score is inferred from static HTML.

### security-csp-header

- Category: security
- Status: unverified
- Severity: info
- Observation: Content-Security-Policy response-header presence is unverified.
- Evidence: No observed response in the required context.
- Recommendation: Review a suitable enforcing policy for the application, test it safely, and verify its effectiveness in a browser. Header presence alone does not prove protection.

### security-hsts-header

- Category: security
- Status: unverified
- Severity: info
- Observation: Strict-Transport-Security response-header presence is unverified.
- Evidence: No observed response in the required context.
- Recommendation: For HTTPS deployments, review HSTS policy, including max-age and subdomain scope, before enabling it. Header presence alone does not verify effective policy.

### security-nosniff-header

- Category: security
- Status: unverified
- Severity: info
- Observation: X-Content-Type-Options response-header presence is unverified.
- Evidence: No observed response in the required context.
- Recommendation: Review MIME types and the nosniff directive. Header presence alone does not verify the directive or application security.

### crawl-access

- Category: seo
- Status: unverified
- Severity: info
- Observation: Crawler access and robots.txt policy were not evaluated.
- Evidence: No crawler impersonation, robots.txt retrieval, or provider inspection was performed.
- Recommendation: Verify the intended crawler policy, live response and crawl observations separately.

### index-state

- Category: seo
- Status: unverified
- Severity: info
- Observation: Actual indexing and search visibility remain unknown.
- Evidence: No provider index, impressions, clicks or ranking data was inspected.
- Recommendation: Use authorized provider evidence for actual indexing and visibility; static checks are not ranking predictions.

### sitemap

- Category: seo
- Status: unverified
- Severity: info
- Observation: Sitemap coverage and discovered URLs were not evaluated.
- Evidence: The auditor did not retrieve or validate sitemap resources.
- Recommendation: Check actual sitemap contents and applicable provider discovery separately.

### content-headings

- Category: seo
- Status: pass
- Severity: info
- Observation: Nonempty headings were observed in the parsed HTML.
- Evidence: Headings with text: 1; H1 headings with text: 0.
- Recommendation: Use useful descriptive headings and a coherent hierarchy. No fixed H1 count, rendered hierarchy, accessibility conformance or ranking is inferred.

### meta-description

- Category: seo
- Status: pass
- Severity: info
- Observation: One nonempty static meta description was observed.
- Evidence: Description declarations: 1; nonempty: 1.
- Recommendation: Use a concise, accurate, distinct description where helpful. A declaration is not a guarantee of a displayed search snippet.

### canonical

- Category: seo
- Status: not_applicable
- Severity: low
- Observation: No HTML canonical declaration was observed.
- Evidence: Canonical link count: 0.
- Recommendation: For duplicate or alternate URLs, choose and declare the preferred canonical URL; absence alone does not prove an indexing defect. HTTP Link headers and provider-selected canonicals are not evaluated.

### a11y-viewport-zoom

- Category: accessibility
- Status: not_applicable
- Severity: info
- Observation: No nonempty viewport declaration was available.
- Evidence: Nonempty declarations: 0; with recognized zoom restriction: 0.
- Recommendation: Avoid preventing user zoom; verify actual browser behavior and applicable accessibility requirements.

### security-insecure-form-action

- Category: security
- Status: not_applicable
- Severity: info
- Observation: No recognized nonempty action or formaction attributes were observed.
- Evidence: Action attributes inspected: 0; explicit HTTP: 0. No forms were submitted.
- Recommendation: Keep form submissions on HTTPS and verify actual destinations, including overrides and scripted behavior.

## Limitations

- Local file mode: no HTTP requests were made and live HTTP response behavior is unverified.
- Static HTML observations only. No browser rendering, JavaScript execution, interaction, or authenticated session was evaluated.
- A passed check establishes only its stated observation. It does not establish search indexing, ranking, traffic, or AI citations.
- No complete accessibility conformance assessment, security certification, or measured performance assessment was performed.
- External resources, robots.txt, sitemap contents, provider indexing evidence, and optional LLM discovery files were not independently verified.
- Source HTML, file paths, target URLs, response headers, and raw parser diagnostics are intentionally excluded. Findings must use controlled, non-sensitive observations.
- The input module recorded additional limitations. Their raw text is not included to avoid disclosing input data.
