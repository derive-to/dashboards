# Threat model

Derive Dashboards runs queries over a host's own data on behalf of people who should see only
part of it. This file lists what it defends against, how, and what it leaves to the host.

## Assets

- **Rows.** A person must see only rows in their tenant that their row policy allows, inside
  every lock of the dashboard or link they came through.
- **Columns.** A person the host refuses a column must learn nothing of its values: not the
  values, and not what filtering, searching or ordering by them would tell.
- **Dashboards.** Only people with the right verb may read, edit or manage one.
- **Public links.** A token grants exactly one stored dashboard at one stored version.

## Who might attack

- A signed-in person reaching rows outside their tenant, policy or a lock.
- A signed-in person reaching a column they are refused: through another field of it, through a
  dashboard someone else built, or by guessing at its values.
- An editor removing a lock without the right to manage the dashboard.
- Anyone holding a public link, trying to widen it.
- A plugin, by mistake or on purpose.

## Defences

| Threat | Defence | Checked by |
| --- | --- | --- |
| A row from another tenant | Every source must declare its tenant binding; the tenant filter is ANDed onto every reference | Spec: `NoRowEscapes` (specs/Access.tla); conformance: another workspace |
| A row the policy forbids | No matching rule means no rows; "all" only from a rule that applies and says so | Spec: `NoMatchNoRows`, `AllNeedsARule` (specs/Policy.tla) |
| A query, a plugin or a context widening the result | The filter that runs is tenant AND policy AND locks AND required AND query; a plugin adds none, and a context reaches it only through the host's own required filters | Spec: `NoRowEscapes` (specs/Access.tla) |
| A lock escaped through a join | A lock on another source restricts facts through one named join; a hidden or missing target fails | Conformance: a lock on a joined source |
| An editor removing a lock | Only lock commands change the lock; a lock change needs `manage` | Spec: `LockKept` (specs/Document.tla) |
| A viewer value on a public link | A rule that needs a viewer value never matches a principal without one | Spec: `ViewerFilterNoRowsWithoutViewer` (specs/Policy.tla) |
| A wrong number | Exact numbers never pass through floats; every engine must equal the oracle | Laws: the exact-sum bound; conformance |

## Columns

A host guards a column in one of two ways ([concepts](docs/concepts.md#sensitive-columns)):
`sensitive: true` on a member, which the library follows through the column, or its own `can`
on named members, asked of whoever reads when `access.everyRead` is set.

| Threat | Defence | Checked by |
| --- | --- | --- |
| A sensitive column read through another member of it (a second field, an expression, a bucket, a join, a min or a sum) | A member answers to every marked member whose column it can show, and is read only by a viewer the host allows each one; a count shows no column and stays open | Spec: `NoColumnEscapes`, `OnlyRefusesMore`, `CountsStayOpen` (specs/Fields.tla); `fields.proof.ts` compares the code with it |
| A mark that reaches further than its author meant, and stops another source's tiles or model check | A mark makes sensitive only columns of the marked member's own source (a `ref` marks its join's own key columns there); the label on a joined source is marked on that source or not at all | Spec: `MarksStayHome`, `NoMarkCrosses` (specs/Fields.tla), each with a mutant that fails it |
| A key column read as the order of a page of rows, where no member shows the key | A key is guarded by its column's marks, however the column was marked (a measure that only counts it included), not by which members show it | Spec: `ColumnOwnersAreOwners`; `sensitive.laws.test.ts`; the column law (a table keyed by a column only a count marks) |
| Rows ordered by a sensitive time nobody wrote down as an order | A source's own `time` orders its rows only when it is not sensitive; else they come in key order, for everyone | `sensitive.laws.test.ts` (every model of its world); `records-order-kept.test.ts` |
| A refused column read through some other path (a tile, its records, a filter's list, a drill, an agent's tool, a draft) | Every query and every page of rows is bound in one place, which applies the sensitive rule always and the reader's `can` under `access.everyRead`; edits pass the same checks | Law: `column-access.laws.test.ts`, over every endpoint the handler lists and every agent op |
| A value guessed by filtering, searching or ordering | A refused member is refused however it is read; rows are never ordered by one, their key included | The same law: the refused viewer's answers are the same on two databases that differ only in the column |
| A field a drill adds itself (`dd_...`) showing what no declared member shows | Each stands for a declared member, which the host is asked about; a count's values are listed only by a declared dimension on its column | `sensitive.laws.test.ts`; the same law (the host is asked only about members it declared) |
| A host rule that names a declared id, walked around by another spelling of it (`task.owner.name` for `person.name`) | `can` and `sensitive` are asked only about sources and members the model declares, by the declaring source's id, on every path: reads, `/meta/values`, and draft edits | The column law records every id the host is asked about, by every person, on every endpoint and agent op, and requires each to be declared |
| A list of an open field's values refused, or a helper read asking for more than the answer shows | A value list and a name lookup are counted by the library's own row count, which answers to no member; they need the field (or the name) and its source, nothing else | `listing.laws.test.ts`, for every open field under each way a host keeps measures back |
| A field of a source the host refuses, read by drilling a tile of another source (`task.owner.name`, a field shown as a name of `person`) | Whatever a drill adds to what its tile showed is asked about as a free question asks: each field, the name it is shown as, and the source of a field that is not the tile's own, with or without `access.everyRead`. One reading of "what this field reads" decides what a drill offers, lists as a column, keeps a step on and then reads | Law: `drill-reads.laws.test.ts`, for each source and member a host can refuse, from a tile and from a free question, the free question itself the oracle |
| A drill that offers a field, or says its rows open, and then refuses them | A drill's offers and promises (`offered`, `can.items`, a tile's `withoutItems`) are made by the same reading of what a field reads as the read that follows | The same law: every offered field answers, and rows said to open do |
| A filter added to a draft on a field of a source its editor may not read | A filter is asked about as a free question grouped by its field: the field's source, the field by its declaring source's id, and the name it is shown as | Law: `filter-reads.laws.test.ts`, the free question itself the oracle |
| A draft made while its author was allowed, published or read after they were refused | A publish and a rebase check what the draft changes under its author's access as it is then, query by query; what it leaves as published or only takes out is not checked; a draft's own lock is checked each time its author reads the draft | The column law (a person refused after building); law: `commit-changes.laws.test.ts` (each kind of change, refused exactly when it reads the field anew); `reader-commit.test.ts` |
| A whole document brought back with a filter its editor may not read | A restore and a copy check every query, filter control, lock and source filter (`scope.bySource`) of the document | `reader-commit.test.ts`; the column law (a copy and a restore of a scoped dashboard) |
| A `can` answer other than `true` read as a grant | Only `true` grants, on every endpoint; one file reads `access` | `grant.laws.test.ts` |

What the rule does not follow is the host's to cover, by marking each field: a column a
source's own `sql` computes from a guarded one, and a second source over the same table. The
model's own structure is not a read: a filter it fixes (a `where`, a segment, a row policy),
and the columns a join matches rows by, so a public field reached through a join on a
sensitive key shows that a match exists, never the key. Counts answer to everyone: how many
rows, how many rows have a value (a drill's row count is one), and how many different values.
A dashboard's own words (titles, a filter's written values, its lock) travel with its
document, and the filters a host adds itself (`compose.required`) are in each answer's receipt
with their values. `hidden` is a listing flag, not access: a hidden field answers when named
by its id.

## Left to the host

- Authenticating people and building the viewer from its own session.
- Checking its context (`context.schema`, `context.resolve`): it is what the browser sent. It
  must never decide identity or tenant, and `refuseContext` messages are shown to the viewer, so
  they name no picks, saved contents or details of its checks. The library keys answers, drills
  and cursors by it and sends it with `vary` and `no-store`; a cross-origin host allows its header.
  `viewer` is never given the resolved context, but reads the request as sent, its context
  header included: it must build the viewer from the session alone.
- Deciding the verbs (`access.can`), unless it uses the sharing plugin; and, where people in
  different roles open the same dashboards, setting `access.everyRead` so `can` is asked of
  whoever reads. Without it a dashboard's own tiles run under `view` on the dashboard.
- Marking every field that shows a guarded column where the library cannot follow it (a
  source's own `sql`, two sources over one table).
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
| A free query reaching a source or member it may not | `/query/run` and the builder need `view` on every source and member they read, then run under the same tenant, policy and lock binding as tiles | `endpoints.test.ts`, `drill-access.test.ts`, `column-access.laws.test.ts` |
| A cached answer served to someone who sees less | Cache keys hold the bound policy, tenant, model and engine identity, locks, required filters, calendar and source epochs | `endpoints.test.ts` (never shares an answer between viewers whose policies bind differently) |
| A client-made drill predicate | A click sends a sealed selection (encrypted and MACed with `secret`), never a predicate; the server rebuilds the population | `drill-guard.test.ts`, `drill-noninterference.test.ts` |
| A drill link opened by someone who sees less | Opening re-binds to the opener's access, a step on a field the opener may not read is left out, an Other link names no group the opener cannot see, and receipts carry keyed hashes and fixed fields | `drill-foreign.test.ts`, `drill-other-link.test.ts`, `drill-distinct-link.test.ts`, `drill-reads.laws.test.ts` |
| Guessing hidden values from cursors or token sizes | Records cursors are sealed and bound to the drill; tokens are padded to fixed sizes | `records-cursor.test.ts`, `drill-noninterference.test.ts` |
| A publish overwriting someone else's change | Publishing pins both the head version and the draft revision; a moved head is refused; every store write is one transaction | `review.test.ts`, `drafts.test.ts`, `store.test.ts`, `postgres-store.test.ts` |
| An agent acting with more than its person | MCP tools call the same endpoints under the host's identity; agents edit their own drafts, reviewed and published like anyone's | `agents.test.ts`, `agent-loop.test.ts`, `mcp-drill.test.ts` |

These tests check the library's logic. They do not certify the SQL driver, the cryptographic
primitives, the host's authentication, or a deployment of many instances (set the same
`secret` on every instance).

## Not yet covered

Public links (a token for one stored dashboard at one version) are designed but not shipped;
their defences will be added here, with their checks, when they land.
