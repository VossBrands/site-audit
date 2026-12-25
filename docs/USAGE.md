# Usage guide

Voss Site Audit inspects one static HTML document. It accepts local HTML by
default when you choose `--file`, or one public HTTPS destination when you
explicitly choose `--url`. Neither mode executes JavaScript or downloads
embedded resources. The audit reports observed conditions and unknowns; it
does not validate search indexing, rankings, AI citations, or full accessibility.

## Prerequisites

Use a trusted checkout and an existing Node.js 22+ runtime. No package install
or API token is required. In the repository root, run:

```sh
node --version
node src/cli.mjs --help
npm test
```

There are no runtime package dependencies. The package is marked private to
prevent accidental npm publication. Direct invocation from source is supported.

## 1. Audit a local fixture or HTML document

POSIX shell (Linux/macOS):

```sh
node src/cli.mjs --file fixtures/healthy.html --base-url 'https://studio.example/pricing'
node src/cli.mjs --file fixtures/needs-review.html --base-url 'https://studio.example/private' --format markdown
node src/cli.mjs --file '/path/to/your page.html' --format json
```

Windows PowerShell:

```powershell
node src/cli.mjs --file 'fixtures/healthy.html' --base-url 'https://studio.example/pricing'
node src/cli.mjs --file 'C:\path\to\your page.html' --format json
```

Fictional example-domain URLs supply only base metadata. The base URL helps
interpret relative links and canonical declarations; no HTTP request or DNS
lookup is sent to it. Remove it if you lack the intended document address.
Do not put secrets into a base URL: shell history and process arguments may
retain it. If a non-sensitive URL includes a query, query information is omitted
from report metadata and exact comparisons requiring that information remain
unverified.

Use an existing regular HTML file encoded in valid UTF-8. Choose an ordinary
local filesystem for offline work, not an OS network mount or remotely mapped
drive. The CLI initiates no HTTP or DNS requests in file mode; operating system
filesystem behavior remains outside the tool's control. Symbolic links, Windows
UNC/device paths and alternate data streams are rejected. File inputs can be at
most 1 MiB. Do not use a secret-containing page when producing a report for others.

## 2. Explicitly opt in to one public URL

Only audit a public site you have permission to inspect. Never pass credentials,
session identifiers, signed links, access tokens or private information in URL
paths or query strings. Accepted queries can be included in the HTTPS request;
URLs may also be retained in shell history, process arguments or server logs,
even when omitted from the generated report. Do not rely on report redaction
to protect the original request.

```sh
node src/cli.mjs --url 'https://example.com/' --format markdown
```

This makes an unauthenticated HTTPS GET request. It does not submit a form, use
credentials, bypass access controls, fetch CSS/JS/images, crawl the site's
links, or request robots.txt, llms.txt, or sitemap.xml. URL mode does not
inherit browser logins. The implementation is deliberately conservative: a
legitimate site may fail the URL safety or content restrictions.

Live network availability depends on DNS, TLS and hosting behavior. Local
tests inject DNS and transport responses. An actual public URL smoke in the
Linux development environment failed safely when DNS was unavailable. A separate Windows Node.js 26.13.1 smoke to the same documentation domain successfully returned HTTP 200 and 25 observations. See [PROJECT_STATUS.md](../PROJECT_STATUS.md) for evidence boundaries. File mode remains useful for a local export of
the intended document even if URL mode cannot connect.

## 3. Save and consume a report

Markdown is the default. JSON is intended for downstream analysis and
integration with existing scripts. Treat all real audit inputs and generated
reports as confidential unless authorized for disclosure. Keep them outside
the repository when possible. For local experiments, the ignored
`.audit-output/` directory is a convenience; it is not an access-control or
encryption boundary. Limit file access to authorized operators.

These examples use only synthetic fixtures:

```sh
mkdir -p .audit-output
node src/cli.mjs --file fixtures/healthy.html --base-url 'https://studio.example/pricing' --format json > .audit-output/report.json
node src/cli.mjs --file fixtures/needs-review.html --base-url 'https://studio.example/private' --format markdown > .audit-output/report.md
```

PowerShell users can create the folder with
`New-Item -ItemType Directory -Force .audit-output | Out-Null`, use the same
audit commands with redirection, then inspect `$LASTEXITCODE`. Shell redirection can create, overwrite, or truncate a file
even if the CLI fails; choose a new filename when preserving prior results.
Check the exit code before consuming the report. Exit 1 with an explicitly selected gate still contains the complete report. Example output files are
[example-report.json](example-report.json) and [EXAMPLE-REPORT.md](EXAMPLE-REPORT.md).
They are synthetic examples, not evidence about a real website. Never replace
them with a real report. The legacy root filenames `report.json` and
`report.md` are also ignored, but ignore rules do not protect already tracked
files, forced additions, copies, shell histories or public issue attachments.
Before a commit or share, review staged paths and their contents; do not share
real customer reports or local captured HTML publicly.

| Exit code | Meaning |
| --- | --- |
| 0 | Audit produced a report (or help was displayed), and any selected gate did not trigger. Findings may still fail or be unverified. |
| 1 | Audit completed with a failed observation that meets the explicitly selected severity gate. A complete report is available on stdout. |
| 2 | Options, input, safety policy, transport, or processing failed. No report generated. |

Add `--fail-on medium` to opt in to a CI gate that triggers only on `fail` observations with medium or high severity. Accepted thresholds are `info`, `low`, `medium`, and `high` (in ascending order). The threshold is inclusive: `info` matches all failed observations, while `high` matches only high-severity failures. Pass, unverified and not-applicable observations never trigger the gate at any severity. Omission preserves exit 0 for a completed audit. The gate changes only process status, not JSON or Markdown output; it does not initiate additional requests.

```sh
node src/cli.mjs --file fixtures/needs-review.html --format json --fail-on medium > .audit-output/gate-report.json
```

Create and restrict the output directory first as above. This intentionally incomplete synthetic page returns exit 1 with its complete report. A CI step can retain the report privately when triggered. Do not ignore exit 2 or publish real reports as public build artifacts.

The CLI deliberately avoids echoing raw paths, URLs, or exception strings.
Detailed input failures are intentionally generic. Check the command, local
file type, size and permissions, runtime, DNS availability and supported URL
policy yourself before retrying. Never respond to a block by disabling TLS
verification or bypassing the destination checks.

The machine-readable contract is defined in [REPORT-SCHEMA.md](REPORT-SCHEMA.md).
Consumers should check `schemaVersion`, use finding IDs rather than message
text, and treat `unverified` independently from `pass` and `fail`.
A successful process exit is not a site readiness grade.

## 4. Resource limits and parser scope

| Boundary | Limit/behavior |
| --- | --- |
| Local or final remote HTML | 1 MiB bytes, valid UTF-8, no null characters |
| Network protocol | Standard-port HTTPS with normal TLS verification |
| DNS | ASCII public host, all returned addresses vetted, max 64 results, selected address pinned |
| Redirects | At most 3, same origin, checked again |
| Network deadline | 12 seconds overall including DNS and redirects |
| Response headers | 16 KiB per request |
| Remote body | HTML/XHTML MIME type, identity/uncompressed encoding |
| Parser | 1 Mi characters, 20,000 elements, depth 128, 128 attributes per element |
| Parser text | 8,192 attribute characters; 16 Ki characters per element text; 64 Ki raw text; 4 Mi aggregate text budget; 256 Ki visible text; 32 diagnostics |
| Report | 2 MiB UTF-8 serialized delivery limit |

The bounded parser is not a WHATWG browser DOM, has limited entity decoding,
and skips or incompletely interprets some constructs. Dynamic content,
shadow DOM, CSS-rendered visibility, script execution, browser accessibility
semantics, and interaction/performance metrics are outside its scope.
Malformed or truncated observations can be unverified or fail processing.
Do not infer actual indexing, crawl behavior, provider rich-result eligibility,
WCAG compliance or exploitability from a static audit. Header presence is
observed evidence, not proof of effective protection.

Use the [security policy](../SECURITY.md) for the trust boundary and
[architecture decision](ARCHITECTURE.md) for implementation contracts.
Review findings and evidence before sharing them. Heuristic report redaction
is not a comprehensive secret scanner; keep private source documents separate
from examples you distribute.
