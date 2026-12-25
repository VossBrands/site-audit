# Report schema version 1

The CLI emits one complete Markdown or JSON report to standard output on exit 0 or opt-in severity-gate exit 1. Exit 1 indicates a completed report containing at least one failed observation at or above the selected inclusive threshold (`--fail-on info|low|medium|high`). Pass, unverified and not-applicable observations do not trigger it. Exit 2 indicates invalid arguments or processing failure and no report; do not treat standard error as report data. Omission of the gate preserves exit 0 on completed audits. The gate changes only process status, not schema or report bytes. A successful exit does not mean the audited page passed every check.

## JSON contract

| Field | Type | Meaning |
| --- | --- | --- |
| `schemaVersion` | integer | Schema version; currently `1`. Consumers should reject unsupported versions. |
| `mode` | string | `file` for local HTML or `url` for an explicitly requested public HTTPS document. |
| `httpStatus` | integer or null | Observed status for URL mode; null for local input. |
| `summary` | object | `total`, `pass`, `fail`, `not_applicable`, `unverified`; counts must sum to total. |
| `findings` | array | Deterministically ordered individual observations. |
| `limitations` | string array | Explicit scope and evidence limitations; raw parser details are excluded. |

Each finding has `id` (stable check key), `category`, `status`, `severity`, `message`, `evidence`, and `recommendation`. A failure describes a specific observed static condition, not a definitive ranking, security or legal judgment. Do not turn the count into a website score. For example, a page with many unverified controls is not necessarily worse than a page with fewer checks, and a page with zero failed checks is not independently certified.

States:

- `pass`: the particular observed static condition was met.
- `fail`: the observed condition conflicts with the check's stated quality or safety expectation.
- `unverified`: evidence, scope or intent is missing, or the static parser cannot support a confident observation.
- `not_applicable`: there is no subject for that check in the supplied scope.

Severity (`high`, `medium`, `low`, `info`) is a prioritization aid, not an exploitation or ranking probability. An observed header's presence is not proof of an effective policy. Actual search indexing, AI citations, rendered accessibility and measured performance cannot be inferred from this report.

## Privacy and determinism

The report excludes input paths and target URLs, raw HTML, response headers, arbitrary source text, and raw parser diagnostics. It includes only controlled check observations and bounded evidence. The defensive redaction layer handles common sensitive patterns but is not a data-loss prevention system. Findings producers must not insert raw source or user data. Always inspect a report before sharing it. For the same input bytes and scope, report ordering and content are deterministic, without a wall-clock timestamp. HTTP input may change between requests.

## Reproduce example reports

From the repository root, with existing Node.js 22+:

```sh
node src/cli.mjs --file fixtures/healthy.html --base-url https://studio.example/pricing --format json
node src/cli.mjs --file fixtures/needs-review.html --base-url https://studio.example/private --format markdown
```

Both example hosts and paths are fictional context metadata, not network targets. [Example JSON](example-report.json) and [example Markdown](EXAMPLE-REPORT.md) are generated from these fixtures, not claims about any real site. Regenerate and inspect them when changing the checks or schema. Do not count examples as independent tests; run the actual integration and module tests with `npm test`.
