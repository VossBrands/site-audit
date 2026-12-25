# Changelog

## Unreleased

### Added

- Optional `--fail-on info|low|medium|high` CI severity gate. Completed reports remain identical; only failed observations meeting the inclusive threshold trigger exit 1. Default completion and error behavior are unchanged.

### Security

- Hardened ignore rules for common local credential/key files and saved audit reports.
- Clarified safe local report storage, public sharing, and the original URL request privacy boundary.

### Documentation

- Updated status and contribution guidance following the initial public release.

## 0.1.0

### Added

- Initial single-document static audit implementation with guarded local/opt-in HTTPS input contract.
- Structured findings and JSON/Markdown report contract.
- Node.js CLI argument handling with deterministic exit behavior.
- Documentation and a read-only, SHA-pinned CI baseline.

Initial source-release series; no package registry publication or hosted service is provided.
