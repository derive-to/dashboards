# Threat model

Derive Dashboards runs queries over a host's own data on behalf of people who should see only
part of it. This file lists what it defends against, how, and what it leaves to the host.

## Assets

- **Rows.** A person must see only rows in their tenant that their row policy allows, inside
  every lock of the dashboard or link they came through.
- **Dashboards.** Only people with the right verb may read, edit or manage one.
- **Public links.** A token grants exactly one stored dashboard at one stored version.

## Who might attack

- A signed-in person reaching rows outside their tenant, policy or a lock.
- An editor removing a lock without the right to manage the dashboard.
- Anyone holding a public link, trying to widen it.
- A plugin, by mistake or on purpose.

## Defences

| Threat | Defence | Checked by |
| --- | --- | --- |
| A row from another tenant | Every source must declare its tenant binding; the tenant filter is ANDed onto every reference | Spec: `NoRowEscapes` (specs/Access.tla); conformance: another workspace |
| A row the policy forbids | No matching rule means no rows; "all" only from a rule that applies and says so | Spec: `NoMatchNoRows`, `AllNeedsARule` (specs/Policy.tla) |
| A query or plugin widening the result | The filter that runs is tenant AND policy AND locks AND required AND query AND plugin additions | Spec: `NoRowEscapes`, `PluginsOnlyNarrow` (specs/Access.tla) |
| A lock escaped through a join | A lock on another source restricts facts through one named join; a hidden or missing target fails | Conformance: a lock on a joined source |
| An editor removing a lock | Only lock commands change the lock; a lock change needs `manage` | Spec: `LockKept` (specs/Document.tla) |
| A viewer value on a public link | A rule that needs a viewer value never matches a principal without one | Spec: `ViewerFilterNoRowsWithoutViewer` (specs/Policy.tla) |
| A wrong number | Exact numbers never pass through floats; every engine must equal the oracle | Laws: the exact-sum bound; conformance |

## Left to the host

- Authenticating people and building the viewer from its own session.
- Deciding the verbs (`access.can`), unless it uses the sharing plugin.
- Database credentials, network isolation and the database's own row security.
- Rate limits in front of the public endpoints.
- On a custom source (`customSource`), applying each request's filters exactly: the library
  binds tenant, policy, locks and required filters into them and checks its plan before each
  call, but the host's code reads the rows. `derive-dashboards check --conformance` proves it
  against the oracle, tenant isolation and row policy included.

## The runtime, the store and drill-in

| Threat | Defence | Checked by |
| --- | --- | --- |
| A request from another site acting as the viewer | A POST whose `Origin` is neither the server's nor in `trustedOrigins` is refused (403) | `endpoints.test.ts` |
| A malformed or widened request body | Every endpoint parses its body with a strict schema and asks `access.can` for its verb before reading anything | `handler.test.ts`, `endpoints.test.ts`, `api-edges.test.ts` |
| A free query reaching a source or member it may not | `/query/run` and the builder need `view` on every source and member they read, then run under the same tenant, policy and lock binding as tiles | `endpoints.test.ts`, `drill-access.test.ts` |
| A cached answer served to someone who sees less | Cache keys hold the bound policy, tenant, model and engine identity, locks, required filters, calendar and source epochs | `endpoints.test.ts` (never shares an answer between viewers whose policies bind differently) |
| A client-made drill predicate | A click sends a sealed selection (encrypted and MACed with `secret`), never a predicate; the server rebuilds the population | `drill-guard.test.ts`, `drill-noninterference.test.ts` |
| A drill link opened by someone who sees less | Opening re-binds to the opener's access, an Other link names no group the opener cannot see, and receipts carry keyed hashes and fixed fields | `drill-foreign.test.ts`, `drill-other-link.test.ts`, `drill-distinct-link.test.ts` |
| Guessing hidden values from cursors or token sizes | Records cursors are sealed and bound to the drill; tokens are padded to fixed sizes | `records-cursor.test.ts`, `drill-noninterference.test.ts` |
| A publish overwriting someone else's change | Publishing pins both the head version and the draft revision; a moved head is refused; every store write is one transaction | `review.test.ts`, `drafts.test.ts`, `store.test.ts`, `postgres-store.test.ts` |
| An agent acting with more than its person | MCP tools call the same endpoints under the host's identity; agents edit their own drafts, reviewed and published like anyone's | `agents.test.ts`, `agent-loop.test.ts`, `mcp-drill.test.ts` |

These tests check the library's logic. They do not certify the SQL driver, the cryptographic
primitives, the host's authentication, or a deployment of many instances (set the same
`secret` on every instance).

## Not yet covered

Public links (a token for one stored dashboard at one version) are designed but not shipped;
their defences will be added here, with their checks, when they land.
