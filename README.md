# Voss Site Audit

Voss Site Audit is an original, dependency-free Node.js command-line tool for **evidence-based static website readiness audits**. It organizes technical search, content, accessibility and security observations into actionable findings, without promising that a website will rank, be indexed or cited by an AI system.

The initial v0.1 series is a single-document auditor. It is not a browser, crawler, search engine, accessibility validator, penetration-testing tool or hosted service.

## Requirements

- Existing Node.js 22 or later.
- A local HTML file, or an explicitly authorized public HTTPS URL. URL mode was smoke-tested with one public example domain; other hosts and environments may fail closed.
- No package installation, account, provider API key, or AI service is needed for the audit code.

Use a trusted, reviewed checkout of this repository. No package registry release is assumed. See the [usage guide](docs/USAGE.md) for commands, examples, troubleshooting and resource limits.

## Quick start

From the catalog root, audit the included synthetic fixtures without network access:

~~~sh
node src/cli.mjs --file fixtures/healthy.html --base-url https://example.test/
node src/cli.mjs --file fixtures/needs-review.html --base-url https://example.test/ --format json
~~~

Or select an existing HTML file you are authorized to inspect:

~~~sh
node src/cli.mjs --help
node src/cli.mjs --file /absolute/path/to/page.html
node src/cli.mjs --file /absolute/path/to/page.html --base-url https://example.test/ --format json
~~~

Windows PowerShell example:

~~~powershell
node src/cli.mjs --file 'C:\path\to\your\page.html' --base-url 'https://example.test/' --format markdown
~~~

The local-file mode reads one existing regular UTF-8 HTML file, up to 1 MiB. It initiates no HTTP requests or DNS lookups and does not fetch scripts, images, links, stylesheets or the canonical destination. Windows UNC and device namespace paths and symbolic links are rejected. An OS-mounted filesystem is outside the tool's control; use an ordinary local filesystem for offline work. The optional HTTPS base URL is metadata for interpreting relative URLs, never a request to that address.

The CLI also defines an explicitly opted-in single-page URL mode:

~~~sh
node src/cli.mjs --url https://example.com/ --format markdown
~~~

Only use this mode on an authorized public site. The transport uses an unauthenticated HTTPS GET on the standard port, with no cookies, authentication headers, script execution or subordinate resource fetching. The public DNS hostname must be unambiguous ASCII, resolve exclusively to vetted public addresses, and be pinned for the connection. IP-literal URLs, URL userinfo, ambiguous or reserved hostnames, and private/local/link-local destination addresses are rejected. Do not supply signed URLs, access tokens or other secrets in URL paths or queries. A URL may be recorded in shell history, process arguments and server/access logs; an accepted URL query can be sent to its destination even though it is excluded from the report.

Limits and support:

- One document and up to three same-origin HTTPS redirects (four requests total); off-origin, unsafe or repeated redirect destinations fail closed. DNS is checked again per redirect.
- A 12-second overall network deadline, including DNS and redirects.
- At most 1 MiB of HTML bytes and 16 KiB of response headers per HTTPS response. Only UTF-8 HTML (Content-Type `text/html` or `application/xhtml+xml`) and uncompressed/identity encoding are supported.
- No automatic HTTP fallback, authentication, crawling, TLS certificate bypass, robots.txt requests or sitemap downloads.

A Linux cloud smoke failed safely before connection because DNS was unavailable. A separate Windows Node.js 26.13.1 smoke to https://example.com/ succeeded (HTTP 200, 25 static observations); this verifies one request, not broad site compatibility. The destination checks are conservative; legitimate sites that require a nonstandard port, cross-origin redirect, compression or other unsupported behavior can be blocked. They are not a general-purpose SSRF containment service. Network behavior in unit tests is injected and synthetic: testing transport options is not equivalent to a verified connection to a live website.

### Output

Use `--format markdown` for a human-readable report (default) or `--format json` for machine processing. When interpreting a finding, distinguish:

| Status | Meaning |
| --- | --- |
| `pass` | The specific static condition was observed and met. |
| `fail` | The observed condition conflicts with the check's explicit expectations. |
| `not_applicable` | The check has no relevant subject in the supplied scope. |
| `unverified` | Required evidence is missing or not available in this audit. |

Severity describes the potential impact of the observed static issue, not a search-ranking or security score. Each finding has a stable identifier, category, status, severity, message, evidence and recommendation. Statuses and findings are not an overall certification. The renderer excludes raw HTML, file paths, target URLs, source headers and parser diagnostics; output uses bounded, controlled observations, with common sensitive patterns redacted as a defense in depth. Redaction is not a comprehensive secret scanner. The CLI limits serialized report delivery to 2 MiB. Treat generated reports as potentially sensitive and keep non-synthetic inputs and outputs outside version control, preferably outside the repository. If a local output directory is needed, use the ignored `.audit-output/` directory and restrict access to it. See the [usage guide](docs/USAGE.md#3-save-and-consume-a-report) for safe output examples. Ignore rules and report redaction do not make a file safe to share.

### Observed check families

| Family | Examples of observations | Not verified by the initial audit |
| --- | --- | --- |
| Search readiness | Static title and description, canonical declarations, robots directives, language, headings, JSON-LD syntax/shape | Actual crawlability, sitemap discovery, search-provider indexing and rankings |
| Answer/discovery readiness | Static answer structure and content cues | Actual AI citations or appearance in answers; optional llms.txt resources |
| Accessibility | Image alt attribute, duplicate IDs, control-name cues, viewport zoom hints | Full accessible-name algorithm, rendered visibility, interactions, complete WCAG assessment |
| Security | Insecure resource/form reference clues; selected header presence in URL mode | Effective security policy, exploitability, credential compromise, complete penetration test |
| Performance | Viewport declaration | Runtime performance, rendering, lab metrics or field data |

A missing header in a local file report is unverified because the HTTP response was not observed. A declared canonical or robots instruction does not establish the provider's index selection.

See [the report schema](docs/REPORT-SCHEMA.md), [example JSON](docs/example-report.json) and [example Markdown](docs/EXAMPLE-REPORT.md) for reproducible machine-readable and human-readable outputs.

By default, successful report generation returns exit code **0** even when findings fail. To use an explicit CI gate, add `--fail-on info|low|medium|high`. A completed audit returns **1** only when at least one reported `fail` has severity at or above the chosen threshold (inclusive); `info` matches any failed observation. Unverified, passed and not-applicable observations never trigger the gate. Both JSON and Markdown reports remain unchanged and complete on exit 1. Invalid options, inaccessible inputs, blocked unsafe destinations and processing failures return **2** and no report. Do not interpret exit 0 as a passing website.

For example, to fail an offline CI step on medium or high findings while retaining its JSON report:

```sh
node src/cli.mjs --file fixtures/needs-review.html --format json --fail-on medium
```

This synthetic fixture triggers the gate. See the [usage guide](docs/USAGE.md#3-save-and-consume-a-report) for interpreting exit status and saving a report safely.

### Scope and limitations

- Only supplied static HTML and, when obtained safely, selected HTTP response metadata are available.
- No JavaScript execution, DOM rendering, screenshots, interaction tests, form submission, external resource fetching or recursive crawling.
- No ranking estimates, traffic predictions, actual indexation/citation claims, real crawler verification, or provider-specific rich-result certification.
- A sitemap, metadata field, accessible response, or structured-data record may support a readiness finding, but does not establish indexing or visibility.
- A static accessibility heuristic does not certify WCAG compliance. A security-header observation does not establish a vulnerability or actual system security.
- Malformed HTML, dynamic rendering, personalization, redirects, server behavior and limited parser coverage can affect observations. Unknown results must remain unverified.
- Reports can be sensitive. Never commit or publicly post real source documents, generated customer reports, secrets or captured production logs. Use fictional files for examples and tests; inspect and sanitize any content before authorized sharing.

## Verification and development

~~~sh
npm test
~~~

Tests use Node's built-in test runner and synthetic local fixtures. Do not interpret a local fixture result as evidence of live website behavior. Check [project status](PROJECT_STATUS.md) and [validation evidence](docs/VALIDATION.md) for exact observations, [architecture](docs/ARCHITECTURE.md) for contracts and limitations, and [security](SECURITY.md) for the transport boundary.

Read [contributing](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md) before proposing a change. Keep test and documentation evidence tied to the reviewed revision; no external services or paid resources are required.

## License and provenance

The project is licensed under the [MIT License](LICENSE). See [source provenance and release integrity](docs/PROVENANCE.md) for origin, independent review, and publication gates. The package remains private to prevent accidental npm publication. The license does not grant trademark rights or rights to other projects, brands, host providers, or third-party material.
