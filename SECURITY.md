# Security

## Trust boundary

The CLI analyzes untrusted document content as data. Never execute fetched scripts, evaluate inline code, follow document-supplied links or instructions, or use page content to change host permissions.

Local input must only read an explicitly selected regular file under the caller's actual filesystem permissions. The input reader rejects symbolic links, Windows UNC/device namespace paths and reads over 1 MiB; it checks the opened descriptor and file identity around reads. It initiates no HTTP requests or DNS lookups. Network-mounted filesystems and other OS-level filesystem behavior are outside this control: use an ordinary local filesystem when offline operation is required. A base URL is metadata, not permission to fetch.

Network input is separately opted in by `--url` for a single authorized public HTTPS document. Transport accepts an unambiguous ASCII DNS hostname on the standard HTTPS port, rejects credentials, IP literals and reserved hostnames, resolves and vets every returned address, pins the selected public address to the connection, and revalidates each same-origin HTTPS redirect. It rejects private/local/link-local destinations, cross-origin redirects, and unsupported content. No authentication, cookies, external resource loads or script execution occur.

Explicit limits: 12-second overall network deadline; no more than three redirects; at most 16 KiB of response headers per request and 1 MiB of valid UTF-8 HTML per final response; no compressed response bodies (identity only). The supported MIME types are `text/html` and `application/xhtml+xml`. Unsafe targets, over-limit responses, invalid content and timeout conditions fail closed. Tests use simulated transport and DNS where applicable; a live endpoint has not been qualified by these tests. These restrictions do not turn the tool into a general SSRF containment service or network boundary.

Never use this tool to probe a live private system, circumvent access controls, perform scanning/enumeration or disclose a vulnerability publicly. The CLI does not submit forms or change a remote site's content. Access decisions remain the operator's responsibility.

## Report safety

The report excludes raw input, file paths, target URLs, source headers and raw parser diagnostics, bounds finding counts and text, and applies heuristic sensitive-pattern redaction. Evidence may contain document-derived information even when redacted. Do not direct the tool at confidential records, secret-bearing URLs or proprietary pages for reports intended for others. Do not publish sensitive values, authorization headers, tokens or raw production pages. Error diagnostics should not reproduce user-supplied URLs or absolute paths.

A heuristic finding is not proof of exploitation or compromise; a clean result does not certify security.

## Reporting

Before public release, unresolved security concerns block publication. Do not post exploitation details, credentials or private records. Use an authorized private maintainer communication route. For a future public repository, verify its GitHub private vulnerability reporting availability before relying on that mechanism.
