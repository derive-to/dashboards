# Governance

Derive Dashboards is maintained by Derive. Decisions are made by the maintainers in public
issues and pull requests.

## Changes

- Every change goes through a pull request and passes CI: formatting, lint (including
  type-aware rules), purity, types, tests, laws, proofs (TLA+ specs checked by everystate), dead-code checks and
  package checks.
- A change to the access kernel (tenancy, row policy, locks, plugin composition) needs the
  matching spec in `specs/` updated in the same pull request.
- A change to how numbers are computed needs the conformance set updated, with each new
  expected answer computed by hand.

## Compatibility

Before 1.0, minor versions may change APIs. From 1.0, the public API follows semantic
versioning, and stored dashboard documents always open in newer versions.

## Security

See [SECURITY.md](SECURITY.md) and [THREAT-MODEL.md](THREAT-MODEL.md).
