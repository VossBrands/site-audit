# Source provenance and release integrity

Voss Site Audit was developed as an independent Voss Labs project. Its
implementation, fixtures, tests, documentation, and community policies were
created for this repository, with AI-assisted development and independent
review. GitHub authorship identifies the account responsible for the change;
it does not imply that every line was manually authored.

## Materials included

| Material | Provenance and license |
| --- | --- |
| CLI, parser, input transport, checks, renderer | Project-specific implementation using Node.js standard APIs; MIT. |
| Tests, local fixtures, generated reports | Synthetic inputs and project-generated examples; MIT. No real site or customer records are needed. |
| Documentation, templates, community policy | Project-authored materials; MIT. |
| LICENSE | Standard MIT license text. |
| CI dependencies | Official GitHub Actions pinned by immutable commit SHA. Actions retain their upstream licensing and are not bundled. |

The Node.js runtime is an external prerequisite and retains its own upstream
licenses. There are no package dependencies or bundled third-party libraries.

## Release review

Before releasing a candidate:

1. Verify the exact source tree, commit history, identity metadata, generated
   reports and fixtures do not contain private records or dependencies on
   unrelated repositories.
2. Verify the current immutable workflow references and permissions.
3. Run the test suite on supported Node.js versions and intended operating
   systems; record observed results and any unsupported environment.
4. Record whether live URL transport was tested on an authorized public
   endpoint; synthetic tests and blocked network access are not proof of live
   operation.
5. Run independent review of file safety, network boundaries, report privacy,
   check semantics, and the license/provenance.
6. Release only the reviewed revision with an accurate changelog. Do not
   claim support, coverage or security properties not established by evidence.

Future changes must record the origin, license, and retrieval version of
external material before inclusion, and must avoid proprietary code, private
data, logos, trademarks and unapproved dependencies. The MIT license applies
to the project's software and documentation, not independent trademark rights
or materials owned by other parties.
