# Project status

## Initial public release

Voss Site Audit is a dependency-free Node.js single-document static audit CLI.
File input, opt-in HTTPS transport, parser, search and quality checks, report
rendering, and CLI orchestration are integrated. Synthetic examples and
public-facing documentation, community policies, templates, and the MIT license
are included.

## Verified evidence

- Node.js 24.24.0 observed in the development environment.
- Integrated test suite: 90 tests passed, 0 failed after security and correctness
  fixes. Includes input boundary checks with synthetic DNS/transport, parser,
  search and quality findings, privacy-safe report rendering, and CLI fixtures.
- Local example reports regenerated from the synthetic fixtures.
- Independent review identified URL query-omission ambiguity and Windows
  UNC/device path concerns; implemented fixes were included in the passing
  integrated suite.
- A live HTTPS smoke in the Linux development environment failed safely because DNS was unavailable. A separate authorized Windows Node.js 26.13.1 smoke to the public documentation domain `https://example.com/` succeeded, HTTP 200, 25 observations. This verifies a single request, not broad site compatibility. Windows local suite: 89 passed, 0 failed, one symlink fixture skipped because symbolic links were not available.

- Hosted CI on Node 22.24.0 passed 90 tests for the reviewed v0.1.0 feature candidate and its pull request. The local Windows symlink skip and Linux DNS limitation remain relevant.
- Current documentation and ignore-rule hardening: offline Node 24.24.0 suite passed 90/90 tests; 22 synthetic credential/output paths matched ignore rules and 9 expected fixture/source/document paths remained visible. Hosted CI for this hardening passed 90/90 on the merged main revision.

## Severity-gate feature (merged, unreleased)

- An optional inclusive `--fail-on` threshold triggers exit 1 only for reported failed observations at or above the selected severity, preserving both output formats and the default completion status. Invalid input or processing failure remains exit 2.
- Focused CLI/renderer test suite: 18/18 passed locally on Node 24.24.0. Independent synthetic oracle: 62/62 passed, including 50 byte-equivalence comparisons across five fixtures, two formats and five gate choices. No real network requests were made. Full candidate local suite: 95/95 passed. Windows Node 26.13.1: 94 passed, one unavailable symlink fixture skipped, zero failures. Hosted CI passed 95/95 tests with zero failures or skips on Node 22.24.0 for the merged revision `968727d7de43f4acedaca801d820049f1fa2aba1` ([main push run 51755662738](https://github.com/VossBrands/site-audit/actions/runs/51755662738)). The feature is included in main and remains unreleased.

## Continuing gates

- Expand actual live HTTPS compatibility checks only under explicitly authorized scope.
- Maintain regression coverage on Linux, Windows and the Node.js 22 CI runtime; no claim for untested platforms.
- Verify the exact hosted CI candidate, immutable references, source/history
  provenance, and independent review before any new release.
- Keep results tied to specific observed evidence; do not claim complete
  accessibility, security, search visibility or runtime performance.
