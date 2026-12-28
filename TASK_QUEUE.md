# Task queue

| Priority | Task | Status | Acceptance |
| --- | --- | --- | --- |
| P0 | CLI contract and orchestration | Local tests passed | Mutually exclusive inputs, deterministic exit behavior, bounded diagnostics |
| P0 | Local and public HTTPS input adapter | Synthetic tests and one HTTPS smoke passed | No HTTP/DNS initiated in file mode, bounded input and vetted destinations; qualify actual supported hosts |
| P0 | Static HTML parser | Local tests passed | Bounded parsing, deterministic extraction, no script execution or resource fetch |
| P0 | Search readiness checks | Local tests passed | Explicit observations, evidence limitations and appropriate statuses |
| P0 | Accessibility/security/content heuristics and report | Local tests passed | Meaningful bounded findings, privacy-safe JSON and Markdown |
| P0 | Synthetic fixture tests and cross-review | 90/90 integrated tests passed (Node 24.24.0) | Exact results recorded; independent review issues addressed |
| P1 | Opt-in CI severity gate | Merged, unreleased; 95/95 full local suite + 62/62 independent cases + 95/95 [hosted main CI](https://github.com/VossBrands/site-audit/actions/runs/51755662738) passed | Default behavior preserved, gate exit 1 with identical output only when reported failures meet threshold; input errors remain exit 2 |
| P1 | Documentation, templates, and MIT license | Included in initial release | Review source provenance, local examples, policy and usage accuracy |
| P0 | Authorized live HTTPS smoke | Windows smoke HTTP 200; Linux cloud DNS unavailable | One safe public request verified; expand only with authorization |
| P0 | Platform compatibility, hosted CI and public release review | Linux/Windows locally checked; v0.1.0 candidate and PR CI passed | Verify exact candidate, source/history audit, license, and actual target-runtime checks |

Begin only scoped, authorized, dependency-ready tasks.
