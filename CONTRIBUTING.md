# Contributing

Keep contributions focused, original, and verifiable. The public initial release is a bounded static auditor; new changes require their own review.

## Development

- Use Node.js 22+ already available in a controlled environment.
- Separate input/transport, document parsing, checks, reporting and CLI orchestration.
- Add deterministic synthetic fixtures for each changed behavior. Include negative paths, malformed input, time/size bounds, privacy and untrusted content. Never use real customer reports, raw production captures, private URLs, actual credentials or personal data as fixtures.
- Keep real inputs and outputs outside the repository. If needed for local experimentation, use the ignored `.audit-output/` directory. Check staged paths and contents; ignore rules can be bypassed or fail to protect already tracked files.
- Run `npm test` and the relevant CLI entry point. Report exact commands, counts and limitations.
- Do not add dependencies, invoke a live provider, use production data, or install software merely to establish a test pass.
- Document new finding IDs, status/severity criteria and evidence limits. Preserve established output contracts or record deliberate breaking changes.
- Avoid assuming support for full browser parsing or claiming WCAG, indexing, ranking, or security outcomes.

Open a focused pull request for independent review. Describe context, scope, tests actually run, any side effects, provenance, limitations and remaining validation. Use meaningful Conventional Commits. Do not merge or publish without applicable authorization.
