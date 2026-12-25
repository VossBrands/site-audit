# Architecture

## ADR-001: Single-document static website audit with strict I/O separation

**Status:** Initial design accepted for local/private development; validation gates remain pending.

### Context

Provide a useful, explainable website-readiness CLI without a browser, external AI providers, paid services, or third-party runtime dependencies. Evidence must distinguish observed static conditions from unavailable live signals.

### Alternatives

- Browser execution can capture dynamic DOM and user interaction, but introduces runtime installation, script execution and network exposure.
- A large crawler increases coverage but requires rate limits, robots policy, storage controls and broader URL trust boundaries.
- A bounded, dependency-free single-document analyzer supports useful local checks with predictable scope and simpler validation.

### Decision

Use Node.js 22+ standard APIs and split concerns into focused modules:

| Module | Contract |
| --- | --- |
| `src/input.mjs` | `readAuditInput({file,url,baseUrl})` returns `{html,url,headers,status,mode,limitations}`. Exactly one input mode; local mode initiates no HTTP/DNS requests. |
| `src/html.mjs` | `parseHtml(html)` returns `{elements:[{tag,attrs,text,offset}],title,visibleText,diagnostics}`. Bounded static extraction, no script execution. |
| `src/search.mjs` | `checkSearch({input,parsed})` returns search-readiness findings. |
| `src/quality.mjs` | `checkQuality({input,parsed})` returns static content, accessibility and security observations. |
| `src/report.mjs` | `renderReport({input,parsed,findings},format)` returns a serialized report string; no network. |
| `src/cli.mjs` | Parse mutually exclusive options and optional severity gate, run authorized input, parse, checks and reporting; limit serialized report delivery to 2 MiB and return predictable exit code. |

The optional severity gate uses the same normalized finding status and severity as the report. Only failed observations at or above the inclusive threshold produce exit 1, with the full report delivered unchanged. By default completed audits return 0; input/report failures override any gate and return 2. No extra network access is involved.

Finding shape:

~~~json
{
  "id": "example-check",
  "category": "example",
  "status": "unverified",
  "severity": "info",
  "message": "Required evidence was not available.",
  "evidence": "A count or other controlled observation.",
  "recommendation": "Verify the condition in an authorized environment."
}
~~~

Allowed statuses: `pass`, `fail`, `not_applicable`, `unverified`. Severity values: `info`, `low`, `medium`, `high`. Findings must identify the scope of observed evidence; no arbitrary aggregate score or certification follows from them.

### Security implications

Local files are read-only, bounded at 1 MiB, and must be regular files. Symbolic links and Windows UNC/device namespace paths are rejected. File descriptor identity and metadata checks guard against local path replacement while reading. No HTTP requests or DNS lookups are initiated in file mode; OS-mounted filesystems remain outside this control. A base URL is metadata only.

Explicit URL mode uses one unauthenticated, standard-port HTTPS document request with no cookie forwarding. The strict ASCII DNS hostname is checked before resolution; returned addresses must all be public, the selected address is pinned to the connection, and same-origin HTTPS redirects are revalidated including DNS. IP-literal URLs, credentials, private/local/link-local destinations and unsafe redirects are blocked. The network deadline is 12 seconds overall; three redirects maximum; response headers are limited to 16 KiB per request and HTML to 1 MiB. Only valid UTF-8 content with HTML/XHTML media type and no compressed response body is supported. Tests use synthetic dependency-injected DNS and transport, not live websites.

Never follow links embedded in the document or execute scripts. Treat all bytes and headers as untrusted. Do not serialize raw input, metadata URLs, headers, source paths, exception messages or diagnostics: the report projects only a bounded finding schema and controlled observations. Pattern-based redaction is defense in depth, not a complete secret scanner. Keep private data out of public fixtures.

### Cost implications

No mandatory paid service or installation. Local tests use an existing Node.js runtime. Hosted CI uses official immutable action references, a read-only token and no persisted checkout credentials. Workflows must remain within the owner's authorized limits.

The official GitHub action release references are:
- [checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1), pinned by full commit SHA.
- [setup-node v7.2.0](https://github.com/actions/setup-node/releases/tag/v7.2.0), pinned by full commit SHA.

### Trade-offs

The parser is not a complete browser DOM. Static heuristics do not establish rendered visibility, actual accessibility or live indexing. The CLI explicitly reports unknown checks and limits findings to the inspected document.

### Validation criteria

- Local fixture path initiates no HTTP/DNS requests; URL mode is opt-in, safety-checked, bounded and does not fetch embedded resources.
- Parsing handles bounded malformed/adversarial inputs without evaluating content.
- Findings have reproducible evidence and expected status/severity.
- JSON/Markdown outputs and error behavior are deterministic and do not leak inputs through exception strings.
- Test the CLI entry point, not only internal helpers. Confirm exact CI and independent review before public release.
