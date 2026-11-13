# Endpoints

The handler from `deriveDashboards(options)` serves these under `basePath` (default
`/api/dashboards`). Every endpoint declares who may call it; there is no default. Bodies are
checked against a strict schema, so an unknown key is a 400. Wire types are in
`@derive-dashboards/core` (`types/api.ts`).

| Path | Method | Access | Returns |
| --- | --- | --- | --- |
| `/meta` | GET | signed in | `MetaResponse`: the sources and members `can` allows, with labels, types and value lists, each measure's aggregate and unit, and each source's one-row joins (so `task.assignee.name` can be offered). Never a table, column or expression; hidden members never, sensitive ones only when `access.sensitive` allows. |
| `/meta/values` | POST | `view` on the member | `ValuesResponse`: a page of the member's distinct values from rows the viewer can read, in code-point order. Body: `{ member, search?, limit? }`. |
| `/dashboards/list` | GET | signed in, then `view` per dashboard | `DashboardListResponse`: the dashboards, the caller's own unpublished ones marked `unpublished`, and `can: { create }` (`edit` on the tenant, with a store). |
| `/dashboards/get` | POST | `view` on the dashboard | `DashboardResponse`: the document at its current version, and `can: { edit, manage, publish }` so a client shows Edit only to those who may (edit needs a store); `publish` is false for an agent, whose draft waits as a proposal. The caller's own dashboard that was never published comes from their draft, marked `unpublished`; to anyone else it is a 404. `hasDraft` says the caller left a draft open, so a client offers to resume it. |
| `/dashboards/tile` | POST | `view` on the dashboard | `TileAnswer`: one tile by reference. Body: `{ dashboardId, widgetId, query?, picks?, version?, draft?, merged?, at? }`. With `draft: true` it runs the caller's open draft; `merged: true` runs what publishing that draft would make now; `at: n` runs published version n, for a preview of it. All three need `edit`, and `at` on a version whose lock differs from the current one needs `manage`. |
| `/dashboards/tiles` | POST | `view` on the dashboard | NDJSON: one `TileLine` per tile as it finishes, then `{ done: true }`. |
| `/dashboards/records` | POST | `view` on the dashboard | `RecordsResponse`: a page of the rows behind a tile, under the same access and filters. Body: a tile reference with `offset?` and `limit?`. |
| `/dashboards/control-values` | POST | `view` on the dashboard | `ValuesResponse`: a filter control's own list, or its member's values under the dashboard's lock. |
| `/dashboards/draft/start` | POST | `edit` on the dashboard | `DraftResponse`: the caller's open draft, or a new one from the current version (a built-in's code document when none is published). Body: `{ dashboardId }`. |
| `/dashboards/new` | POST | `edit` on the tenant | `DraftResponse` of a new, unpublished dashboard. Body: `{ title, requestId?, from? }`; a retried `requestId` returns the same dashboard. `from: { dashboardId, version }` starts it as a copy of that published version, read by the rule for earlier versions (`edit`, and `manage` when its lock differs) and with every query in it one the caller may read. Only its maker sees it until its first publish. |
| `/dashboards/draft/apply` | POST | `edit`, plus `view` on what each new query reads, plus `manage` for a lock change | `{ draft, acknowledged }`. Body: `{ dashboardId, baseRevision, commands }`, 1 to 100 commands, all or nothing. A retried `commandId` with the same body is acknowledged, not applied twice. |
| `/dashboards/draft/undo` | POST | `edit` on the dashboard | `{ draft, undone }`. Body: `{ dashboardId, expectedRevision }`. Steps back the draft's last edit (one apply); `undone` holds its commands, so Redo applies them again. `NOTHING_TO_UNDO` when none is left. |
| `/dashboards/draft/preview` | POST | `edit` on the dashboard | `Preview`: what publishing would do now, writing nothing. `head` (the current version), `base` (where the draft started), `doc` (the result), `changes` (from the current version), `since` (what others published since the draft started), `refused` (each change that no longer applies, with its reason and widget) and `publishedBy`. Body: `{ dashboardId }`. |
| `/dashboards/draft/rebase` | POST | `edit`, plus `view` on every query of each widget put back | `DraftResponse`. Body: `{ dashboardId, expectedRevision, head, drop?, restore? }`. Moves the draft onto version `head`: the `drop` command ids are left out, the `restore` widgets are put back as the caller's draft has them (a widget it no longer has cannot be put back; drop the change instead), the rest replay. All must apply, or nothing changes. Refused before anything is published. |
| `/dashboards/draft/publish` | POST | `edit` on the dashboard; never an agent | `PublishResponse`: `{ dashboardId, version, replayedOn? }`. Body: `{ dashboardId, expectedRevision, requestId, head }`. `head` is the version the preview was on: if another was published since, nothing is published and the answer is 409 `HEAD_MOVED`, so the person reviews again. If the draft started before `head`, its commands replay on it as the preview showed; a change that no longer applies is 409 `REPLAY_REFUSED` until it is dropped or put back. A retried `requestId` returns the version it made. A draft with no edits closes without making a version. |
| `/dashboards/draft/discard` | POST | `edit` on the dashboard | `{ discarded: true, removed }`. Body: `{ dashboardId, expectedRevision }`. A dashboard never published goes with its draft (`removed: true`), unless another editor has it open. |
| `/dashboards/versions` | POST | `view` on the dashboard | `{ versions }`: the published versions, newest first, each with its time, `basedOn` and `restoredFrom`, and its author and `proposedBy` (the agent whose proposal it was) for those who may edit (who published is the host's people, not every viewer's business). Body: `{ dashboardId }`. |
| `/dashboards/version` | POST | `edit` on the dashboard; `manage` when its lock differs from the current one (the one rule for an earlier version, which tiles `at` and a copy share) | `{ version, document }`: an earlier version's document, for a preview of it in place. Body: `{ dashboardId, version }`. |
| `/dashboards/restore` | POST | `edit` on the dashboard; never an agent | `PublishResponse`. Body: `{ dashboardId, version, requestId }`. Publishes an old version as the next one; the versions between stay in the history, and open drafts replay onto it when they publish. |
| `/dashboards/proposals` | POST | signed in, then `edit` per dashboard | `{ proposals }`: the open drafts agents made for the caller, each with its agent, start version and changes. Body: `{ dashboardId? }`. |
| `/dashboards/proposals/adopt` | POST | `edit`, plus every query and lock checked against the caller | `DraftResponse`: the agent's proposal as the caller's own draft, naming the agent (`proposedBy`); the proposal closes. Body: `{ dashboardId, agentId, revision }`, the revision listed: if the agent changed it since, the answer is 409 `DRAFT_CONFLICT`. Refused while the caller has edits of their own open. |
| `/dashboards/proposals/decline` | POST | `edit` on the dashboard | `{ declined: true }`: closes the proposal unpublished. Body: `{ dashboardId, agentId }`. |
| `/query/run` | POST | `view` on every source and member the query reads | `QueryAnswer`: a free query (the widget builder's preview, an agent's question). |
| `/query/batch` | POST | as `/query/run`, per query | NDJSON: one `QueryLine` per query, then `{ done: true }`. |
| `/query/records` | POST | as `/query/run` | `RecordsResponse` for a free query. |
| `/query/validate` | POST | signed in | `ValidateResponse`: every reference that does not resolve, with its path. Runs nothing. |

## Draft commands

`/dashboards/draft/apply` takes 1 to 100 commands, each with its own `commandId` (any unique
string; a retry with the same id and body is acknowledged, not applied twice):

| `type` | Fields | Does |
| --- | --- | --- |
| `meta.set` | `title?`, `description?` | Renames or describes the dashboard. |
| `widget.add` | `tab`, `id`, `widget`, `at: { x, y, w, h }` | Adds a widget; if the place is taken, it goes below. |
| `widget.update` | `id`, `title?`, `kind?`, `display?` | Changes how a widget looks. |
| `widget.setQuery` | `id`, `name`, `query` | Replaces one of a widget's queries. |
| `widget.move` | `id`, `tab`, `at` | Moves or resizes a widget; what it lands on moves down, and everything floats up into the space left. |
| `widget.remove` | `id` | Removes a widget from every tab; the rest float up. |
| `control.add`, `control.remove` | `control` or `id` | Adds or removes a filter control. |
| `lock.set`, `lock.remove` | `entry` or `id` | Changes the lock; needs `manage`. |

Give a publish a `requestId` that names the draft at its revision (the React client uses
`author:generation:revision`), so a retried publish returns the version it made.

Every draft answer carries `changes` (what it changes from where it started, as a person
reads it: widgets added, removed, edited or moved; the title; a filter; the lock) and `steps`
(how many edits Undo can step back through).

## Review before publish

A person's client publishes in three steps, and so can a script acting as that person (an agent stops after its edits: its draft waits as a proposal):

1. `POST /dashboards/draft/preview` shows what would go live, on the current version.
2. When `refused` is not empty, `POST /dashboards/draft/rebase` drops each of those changes or
   puts its widget back.
3. `POST /dashboards/draft/publish` with the preview's `head`. If someone published in
   between, the answer is `HEAD_MOVED` and nothing went live; preview again.

## Agents

A host marks an agent in its viewer: `agent: { for: "<person's id>" }`. The agent drafts as
itself, one draft per dashboard for each person it acts for, with every edit checked against its own access, and cannot publish or restore. Its
draft is a proposal for that person, who lists it, adopts it as their own draft (every query
and the lock checked again against them) and publishes it, or declines it. The version names
both: `author` is the person, `proposedBy` the agent.

## Rules every endpoint follows

- **Drafts are per person.** Each editor has one draft per dashboard. Viewers see the
  published version until a draft is published. Every apply names the revision it was made
  against; another revision is a 409 (`DRAFT_CONFLICT`), so a client reloads the draft.

- **By reference.** Tiles, records and control values name a dashboard and a widget; the
  stored query is composed on the server, so the dashboard's lock never depends on the client.
  A `version` in the body is an expectation: a dashboard at another version is a 409
  (`VERSION_CONFLICT`).
- **Free queries are a different grant.** `view` on a dashboard runs its stored queries; it is
  not a grant to run any query. A free query needs `view` on each source and member it reads.
- **Sensitive members** are refused on every path unless `access.sensitive` says yes.
- **Origin.** A POST whose `Origin` is neither the server's nor in `trustedOrigins` is a 403,
  so another site cannot drive a signed-in viewer's session.
- **Deadline.** Each query runs under `query.deadlineMs` (default 15 s); past it is a 504
  (`QUERY_TIMEOUT`).
- **Errors** are `{ error: { code, message, issues? } }`, with codes from `docs/errors.md`. In a
  stream, a refused tile or query is its own line and the others still answer.

## Calling from your server

Every endpoint is also a call on `dashboards.api`, the way better-auth's are on `auth.api`: the
library's by name (`api.getDashboard`, `api.listDashboards`, `api.queryRun`, …) and each
plugin's under its id (`api.notes.add`). Pass the incoming `request`: the call runs on its URL
and headers, so your `viewer`, `database(request)` and `connections` see what they would over
HTTP, and goes through the same access check, body schema and hooks; it answers with the value,
and a refusal throws `HttpError` with its code. With only `headers`, the call runs on a
placeholder URL (`http://server.call`), so do not read the tenant from the URL then.

```ts
const dashboard = await dashboards.api.getDashboard({
	body: { dashboardId: "default:overview" },
	request,
});
```

The paths, bodies and answers of the library's endpoints are one type, `CoreContract` in
`@derive-dashboards/core`: the server is checked against it, and the React client is written
from it.

## Answers a client can trust

Every answer carries `dd-contract`, the fingerprint of the contract's answers
(`CONTRACT_VERSION`). A client from another release refuses an answer that carries a different
one (`CONTRACT_MISMATCH`, "reload the page") instead of reading a shape it does not know. An
answer with no fingerprint is refused the same way unless the client checks answers with
schemas (below), so a proxy that strips the header, or a cross-origin server that does not
expose it (`Access-Control-Expose-Headers: dd-contract`), cannot turn the check off silently.

To also check every answer's shape, give the client the schemas:

```ts
import { answerSchemas, tileLineSchema } from "@derive-dashboards/core/schema";

const client = createDashboardsClient<typeof dashboards>({
	schemas: { answers: answerSchemas, tileLine: tileLineSchema },
});
```

It is off by default, as in better-auth's and tRPC's clients, so the schema library stays out of
the bundle; with it on, an answer of the wrong shape is refused, naming the endpoint, and
nothing the client reads is assumed. The server's real answers are tested against the same
schemas.

## Plugins and hooks

A plugin's `endpoints` are mounted at their own paths beside these; two endpoints at one method
and path refuse to start. Its `hooks.before` run after access is checked and before the
handler; `hooks.after` run after it, in plugin order, for every path their matcher accepts.

## The result cache

Off unless `cache` is given. An answer is keyed by the bound query, the lock and required
filters, every source's bound row policy for the viewer, the calendar, the row cap, and an
epoch per source it can depend on (what it reads, what its lock is on, and their `via`
parents). It is fresh for `cache.ttl` seconds and, with `staleTtl`, served stale while one
refresh runs. Equal requests in flight share one computation. After a write, call
`api.cache.invalidate({ tenant, sources })`; it bumps those epochs, so older answers are never
read again. Entries live in `secondaryStorage` when given, otherwise in the process.

A range that includes the current unit ends at now floored to `cache.quantum` seconds
(default 60), so equal requests within it share one answer. Every answer's receipt says
`cache: "hit" | "stale" | "miss" | "off"`.
