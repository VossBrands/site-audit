# Validation and known limitations

The initial Site Audit implementation was developed as independent modules and reviewed by contributors who did not author the module under review. Unit tests and CLI integration tests use synthetic inputs. This is a static audit tool, not a compliance assessment or security boundary for a multi-tenant service.

## Run the checks

Use an already installed Node.js 22 or later. From the repository root:

```sh
npm test
```

No package download, installation, model inference, hosted service or API key is necessary. Tests exercise the CLI through its real entry point, parse synthetic files, and use isolated dependencies for HTTPS requests. No unit test sends a real request. The separate optional URL smoke check must be authorized for a selected public HTTPS destination.

## Independent review and regressions

| Concern reproduced during review | Correction and retained evidence |
| --- | --- |
| Legacy double-escaped script content could prematurely close in an approximate parser and produce false title/metadata findings. | Fail closed on ambiguous raw script markup; retain a diagnostic and do not emit phantom metadata. Added synthetic regression. |
| URL query omission could incorrectly imply exact canonical equivalence. | Record whether a query was omitted, keep query text out of reports, and mark exact canonical equivalence unverified. |
| Separate X-Robots-Tag fields could be coalesced, hiding general restrictions; oversized selected headers could look absent. | Preserve distinct bounded fields where available; mark discarded/ambiguous evidence unverified rather than assuming absence. |
| Truncation could cause a false failure or false positive for missing or unique tags and JSON-LD validity. | Propagate parser diagnostics and use unverified for incomplete observations. |
| Static accessibility cues could misclassify textarea value, hidden-descendant button text and inert controls. | Separate raw value suppression from actual hidden state, ignore inherited inert controls and mark ambiguous naming cues unverified. |
| Explicit HTTP references without a double slash could be missed. | Recognize the explicit HTTP scheme conservatively without fetching resources. |
| Windows UNC/device paths could cross local-file boundary into network or special filesystem access. | Reject such paths before filesystem access. The tool makes no HTTP/DNS requests in file mode, but the operating system controls mounted storage. |

## Input safety

Separate synthetic probes exercised malformed/private URL variants, special-purpose IPv4/IPv6, mixed public/private DNS answers, same-origin redirect re-resolution, cross-origin/unsafe redirects, pinned lookup host mismatch and redirect count. The parser was spot-fuzzed on 2,000 deterministic malformed synthetic token streams (6,329 extracted elements), with offsets, parent ordering and null-prototype attributes staying within the checked invariants. One maximum-size nested-frame stress input completed; this is not a formal complexity proof or exhaustive fuzzing campaign.

The real entrypoint produced deterministic JSON for a healthy fictional page and Markdown for an intentionally incomplete page. Raw synthetic source strings, script content, target URLs and private file names were not emitted. Report sanitization is defense in depth, not a general-purpose data-loss prevention system; findings producers must avoid raw source data.

## Evidence boundaries

Local and CI checks establish only the tested code and environment. A cloud URL smoke attempt to the documentation domain failed closed at DNS resolution. A separate Windows Node.js 26.13.1 smoke to `https://example.com/` returned HTTP 200 and a valid schema-v1 report containing 25 observations. One successful request does not establish every site, OS or DNS environment. Linux local: Node 24.24.0, 90 passed. Windows local: 89 passed, one symlink fixture skipped because symbolic links were unavailable. Successful synthetic transport tests are not permission to probe private or third-party systems. The initial release claims neither general web compatibility nor full standards conformance for the parser. See [Architecture](ARCHITECTURE.md), [report schema](REPORT-SCHEMA.md) and [Security](../SECURITY.md).
