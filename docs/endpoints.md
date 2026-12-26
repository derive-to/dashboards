# Endpoints

The handler from `deriveDashboards(options)` serves these under `basePath` (default
`/api/dashboards`). Every endpoint declares who may call it; there is no default. Only `true`
from `access.can` grants: `"yes"`, `1` or any other answer refuses, the same on every endpoint,
and a server made without an `access.can` function does not start (`AccessOptionError`, naming
the option). Bodies are checked against a strict schema at every depth (a widget, a query, a
filter, a lock entry inside a command), so an unknown key is a 400 that names it and the key it
most likely meant: `commands.0.entry: Unknown key "troughh". Did you mean "through"?`. Wire
types are in `derive-dashboards/core` (`types/api.ts`).

| Path | Method | Access | Returns |
| --- | --- | --- | --- |
| `/meta` | GET | signed in | `MetaResponse`: the sources and members `can` allows, with labels, types and value lists, each source's `description` where the model gives one, each measure's aggregate and unit, and each source's one-row joins (so `task.assignee.name` can be offered). A dimension kept out of drills says `drill: false`; a member that takes parameters lists them in `params`. Never a table, column or expression; hidden members never, sensitive ones (marked so, or showing a sensitive member's column) only when `access.sensitive` allows. The host is asked about a source first, then, only for a source the viewer may read, about each member the model does not hide (`sensitive`, then `can`). A `can` or `sensitive` that throws for one source or member withholds that one, tells `onError`, and leaves the rest of the listing answered. |
| `/meta/schemas` | GET | signed in | JSON Schemas (draft 2020-12) of one edit command, a free query and filter picks, from the same schemas the server checks with, so an agent framework builds its tool definitions from them; and, under `display`, the display options of each built-in kind of widget. Optional `rendererKinds` lists the exact kinds configured for the paired UI. An absent field means the server has no list. |
| `/meta/values` | POST | `view` on the member and its source, by the ids the model declares (`person.name` and `person` for `task.owner.name`), and on the name it is shown as; no measure | `ValuesResponse`: a page of the member's distinct values from rows the viewer can read, in code-point order. Body: `{ member, search?, keys?, limit? }`: `keys` asks for those values alone, each with its name, to say a saved pick by name. For a member shown by another's name (`shownAs`), `labels` holds the name of each value in `values`, and of no other. `more` is true when values follow the page, and when a host's query engine answered a cut list (`truncated`): the list is then not every value. |
| `/dashboards/list` | GET | signed in, then `view` per dashboard | `DashboardListResponse`: the dashboards, the caller's own unpublished ones marked `unpublished`, and `can: { create }` (`edit` on the tenant, with a store). |
| `/dashboards/get` | POST | `view` on the dashboard | `DashboardResponse`: the document at its current version, and `can: { edit, manage }` so a client shows Edit only to those who may (edit needs a store). The caller's own dashboard that was never published comes from their draft, marked `unpublished`; to anyone else it is a 404. `hasDraft` says the caller left a draft open, so a client offers to resume it. |
| `/dashboards/open` | POST | `view` on the dashboard; each part as its own endpoint | NDJSON, a dashboard in one request: first `{ opened: { dashboard, tiles, beside, picks, context } }`, then in the order they finish a `TileLine` per tile (`i` is its place in `opened.tiles`) and `{ beside, ok, result }` or `{ beside, ok: false, error }` per endpoint asked for beside it, then `{ done: true }`. Each part answers exactly what its own endpoint would; one refused changes no other. Body: `dashboardId`, `picks?`, `beside?` (`"/meta"`, and `"/notes/list"` with the notes plugin), and the tiles: `tab: { id?, first, after? }` (that many of the tab's tiles, in reading order), or `tiles` and `after?` by name, or none. |
| `/dashboards/tile` | POST | `view` on the dashboard; with `access.everyRead`, `view` on each source and member the tile reads | `TileAnswer`: one tile by reference, with `drill` (its sealed execution and a selection per row, for the first 1,500 rows, with `reason` past that; `previous`, a selection per row of `compare.rows`; with `time.whole`, `whole` and `previousWhole` for the rows of `whole` and `compare.whole`; none on a merged preview or a public link). Body: `{ dashboardId, widgetId, query?, picks?, version?, draft?, merged?, at? }`. With `draft: true` it runs the caller's open draft; `merged: true` runs what publishing that draft would make now; `at: n` runs published version n, for a preview of it. All three need `edit`, and `at` on a version whose lock differs from the current one needs `manage`. |
| `/dashboards/tiles` | POST | as `/dashboards/tile`, per tile | NDJSON: one `TileLine` per tile as it finishes, then `{ done: true }`. A tile its reader may not read is its own `FORBIDDEN` line. `after?` names tiles to read once those in `tiles` leave room, a few at a time (`i` counts on from `tiles`); `DashboardResponse.tilesAfter` says a server takes it. At most 50 in all. |
| `/dashboards/records` | POST | as `/dashboards/tile`, and for the columns shown, the fields ordered by and the fields on the source's key | `RecordsResponse`: a page of the rows behind a tile, under the same access and filters. Body: a tile reference with `after?` and `limit?`; `next` in the answer is the `after` of the page after it, an opaque cursor (`CURSOR_INVALID` for any other). |
| `/dashboards/slices` | POST | as `/dashboards/tile`, for each tile of the tab | `SlicesResponse`: the grouped rows a client answers a tab's tiles from (`local` answers), each read as a tile is under the viewer's access, lock and required filters; the tiles each slice answers with their columns; and `model`, the members they read, with no table, sql, policy or join. A slice cut short, with values that did not read, or past the tab's budget of rows (four times `query.maxRows`, the first tiles' slices first) is refused whole (`SLICE_INCOMPLETE`) and its tiles are left to `/dashboards/tiles`. Served only where the host sets `query.slices: true`; otherwise every tile is `unfit: "off"`. Body: `dashboardId`, `version?`, `widgets` (up to 50) and `picks?`. |
| `/dashboards/drill` | POST | what the origin's tile needs, plus `view` on each field a step or Breakdown adds, and on the source's records for Records | `DrillAnswer`: `{ summary, path, state, view }`. Body: `{ state: DrillState, page?: { after?, limit? } }`. The state names its origin (`{ kind: "dashboard", dashboardId, widgetId, query?, picks, document? }`), the line clicked (`entry`, needed when the tile has more than one), the sealed `execution` and `path` from the answer, and the view (`breakdown` with a `member` and an optional `search`, or none to let the server pick; `trend` with a `grain`; `comparison` with a grouping `member` and optional `thenBy`; `items` (Records), with `numerator: true` for only a ratio's numerator rows; `explanation`), and `views`, the view each earlier step had. `summary`: `value`, `clicked`, `itemCount`, `semantics`, `share`, `can` (each view, or why not), `receipt`, `column`, `noun`. `path`: one breadcrumb per selection. `state`: the state as normalized. `view`: an answer with a selection per row and the fields offered (with `change: true` when its columns are now, before and change; `searchable` when it takes a search), a page of items (`next` is the `after` of the page after, bound to this drill), or a formula's operands. Refusals: `SELECTION_INVALID`, `DRILL_UNSUPPORTED` (with why), `DRILL_STALE`, `DRILL_DENIED`, `CURSOR_INVALID`. |
| `/dashboards/control-values` | POST | `view` on the dashboard; with `access.everyRead`, `view` on the control's member and its source | `ValuesResponse`: a filter control's own list, or its member's values under the dashboard's lock, with `labels` as `/meta/values` gives them. Either is refused to a viewer the member is sensitive for. |
| `/dashboards/draft/start` | POST | `edit` on the dashboard | `DraftResponse`: the caller's open draft, or a new one from the current version (a built-in's code document when none is published). Body: `{ dashboardId }`. |
| `/dashboards/new` | POST | `edit` on the tenant | `DraftResponse` of a new, unpublished dashboard. Body: `{ title, requestId?, from? }`; a retried `requestId` returns the same dashboard. `from: { dashboardId, version }` starts it as a copy of that published version, read by the rule for earlier versions (`edit`, and `manage` when its lock differs) and with every query in it one the caller may read. Only its maker sees it until its first publish. |
| `/dashboards/draft/apply` | POST | `edit`, plus `view` on what each new query and filter reads, plus `manage` for a lock change; nothing the edit reads (a query, a filter, a lock) may be sensitive for the editor | `{ draft, acknowledged }`. Body: `{ dashboardId, expectedRevision, expectedGeneration?, commands }`, 1 to 100 commands, all or nothing. A retried `commandId` with the same body is acknowledged, not applied twice, even when it names the revision it was first sent against; a `commandId` used twice in one batch is `DUPLICATE_COMMAND_ID`. Ids a command adds (widgets, tabs, filters) are 1 to 128 letters, digits, `_ . : -`; a new widget needs a query named `main`; a filter must name a field the model has and the caller may read. |
| `/dashboards/draft/undo` | POST | `edit` on the dashboard | `{ draft, undone }`. Body: `{ dashboardId, expectedRevision, expectedGeneration? }`. Steps back the draft's last edit (one apply); `undone` holds its commands, so Redo applies them again. `NOTHING_TO_UNDO` when none is left. |
| `/dashboards/draft/preview` | POST | `edit` on the dashboard | `Preview`: what publishing would do now, writing nothing. `head` (the current version; a publish sends it back), `revision` (the draft revision shown; a publish sends it as `expectedRevision`), `base` (where the draft started), `doc` (the result), `changes` (from the current version), `since` (what others published since the draft started), `refused` (each change that no longer applies, with its reason and widget), `overlaps` (each change of the caller's to a part of a widget, its title, kind, display, query or place, that the newer version also changed; it still applies on top) and `publishedBy`. Body: `{ dashboardId }`. |
| `/dashboards/draft/rebase` | POST | `edit`, plus `view` on every query of each widget put back; and what the moved draft changes from version `head` is checked as a publish is (below), so a refused change must be dropped | `DraftResponse`. Body: `{ dashboardId, expectedRevision, expectedGeneration?, head, drop?, restore? }`. Moves the draft onto version `head`: the `drop` command ids are left out (an id the draft does not have is `EDIT_REFUSED`, so a typo is not silently ignored), the `restore` widgets are put back as the caller's draft has them (a widget it no longer has cannot be put back; drop the change instead), the rest replay. All must apply, or nothing changes. Refused before anything is published. |
| `/dashboards/draft/publish` | POST | `edit` on the dashboard; and as the author's access stands now, nothing the draft changes (a widget's queries, a filter, a lock entry) may be sensitive for them or, with `access.everyRead`, read what `can` refuses them: `FORBIDDEN`, naming the member, and the draft stays | `PublishResponse`: `{ dashboardId, version, replayedOn? }`. Body: `{ dashboardId, expectedRevision, expectedGeneration?, requestId, head }`. `head` is the version the preview was on: if another was published since, nothing is published and the answer is 409 `HEAD_MOVED`, so the caller reviews again. If the draft started before `head`, its commands replay on it as the preview showed; a change that no longer applies is 409 `REPLAY_REFUSED` until it is dropped or put back. A retried `requestId` returns the version it made; the same id sent with new edits is `REQUEST_REUSED`. A draft with no edits closes without making a version. |
| `/dashboards/draft/discard` | POST | `edit` on the dashboard | `{ discarded: true, removed }`. Body: `{ dashboardId, expectedRevision, expectedGeneration? }`. A custom dashboard never published goes with its draft (`removed: true`), unless another editor has it open. |
| `/dashboards/versions` | POST | `view` on the dashboard | `{ versions, next? }`: a page of 50 published versions, newest first (send `next` as `before` for the page after), each with its time, `basedOn` and `restoredFrom`, and its author (a person or an agent) for those who may edit (who published is the host's people, not every viewer's business). Body: `{ dashboardId, before? }`. |
| `/dashboards/version` | POST | `edit` on the dashboard; `manage` when its lock differs from the current one (the one rule for an earlier version, which tiles `at` and a copy share) | `{ version, document }`: an earlier version's document, for a preview of it in place. Body: `{ dashboardId, version }`. |
| `/dashboards/restore` | POST | `edit` on the dashboard, plus `view` on what every query, filter and source filter (`scope.bySource`) of that version reads, none of it sensitive for the editor; `manage` when its lock differs | `PublishResponse`. Body: `{ dashboardId, version, requestId }`. Publishes an old version as the next one; the versions between stay in the history, and open drafts replay onto it when they publish. |
| `/query/run` | POST | `view` on every source and member the query reads | `QueryAnswer`: a free query (the widget builder's preview, an agent's question), with `drill` (its sealed execution and a selection per row) for a signed-in viewer. A query with `time.whole` also gets `whole.rows` (and with a comparison `compare.whole.rows`): the query without its grain, read in the same session ([concepts](concepts.md)). |
| `/query/batch` | POST | as `/query/run`, per query | NDJSON: one `QueryLine` per query, then `{ done: true }`. |
| `/query/drill` | POST | signed in, plus `view` on every source and member the query and drill read | `DrillAnswer` for a drill whose origin is a free query (`{ kind: "query", query }`), as `/dashboards/drill`. |
| `/query/records` | POST | as `/query/run` | `RecordsResponse` for a free query. Body: `query`, `after?`, `limit?` and `order?` (up to four `[dimension, "asc" \| "desc"]`, the source's key breaking ties; without it, the source's own order, whose field the viewer needs `view` on too; a field the viewer may not read, or a sensitive one, is refused with `FORBIDDEN`, one the source lacks with `QUERY_INVALID`), paged as `/dashboards/records`. Records carry raw values, without `labels`. |
| `/query/validate` | POST | signed in | `ValidateResponse`: every reference that does not resolve, with its path. Runs nothing. |

The React panel stores `fields: true` in its items view when All fields is open, so Back and shared links restore that layout. The server accepts this flag and returns the same permitted record columns for either layout. Switching layouts reuses the loaded records. A `comparison` response carries the measures and totals in `view.answer` and omits the single-measure `summary`. On a trend, `view.throughNow` tells the client whether the range ends at the current reporting cutoff. The cutoff can precede `receipt.computedAt` when the server rounds a rolling range.

## Draft commands

`/dashboards/draft/apply` takes 1 to 100 commands, each with its own `commandId` (any unique
string; a retry with the same id and body is acknowledged, not applied twice):

| `type` | Fields | Does |
| --- | --- | --- |
| `meta.set` | `title?`, `description?` | Renames or describes the dashboard. |
| `widget.add` | `tab`, `id`, `widget`, `at: { x, y, w, h }` | Adds a widget; if the place is taken, it goes below. |
| `widget.update` | `id`, `title?`, `kind?`, `description?`, `options?`, `display?`, `step?` | Changes how a widget looks; an empty `description` removes it (280 characters at most). `options: { set?, remove?, in? }` edits its options key by key (or, with `in`, the entries of one that is a map), so two people's edits of different ones both stay; `display` replaces them all. Edits in a row that name one `step` are one step of Undo. |
| `widget.setQuery` | `id`, `name`, `query` | Replaces one of a widget's queries. |
| `widget.removeQuery` | `id`, `name` | Takes an optional query off a widget. |
| `widget.move` | `id`, `tab`, `at` | Moves or resizes a widget. A move dropped onto a tile swaps places with it when both fit; otherwise what it lands on moves down. Rows left empty close up; no other tile changes rows. |
| `widget.remove` | `id` | Removes a widget from every tab; rows left empty close up, and a gap in a row stays until closed. |
| `tab.add` | `id`, `title`, `at?` | Adds an empty tab at a position (the end by default). |
| `tab.update` | `id`, `title` | Renames a tab. |
| `tab.move` | `id`, `to` | Moves a tab to a position, counting from 0. |
| `tab.remove` | `id` | Removes a tab and the widgets on it; the last tab cannot be removed (`TAB_LAST`). |
| `tab.arrange` | `id`, `layout` | A tab's whole layout at once; the widgets named may come from any tab. One it does not name stays, below. |
| `control.add`, `control.update`, `control.remove` | `control` or `id` | Adds, changes or removes a filter control. |
| `control.move` | `id`, `to` | Moves a filter to a position, counting from 0. |
| `scope.set` | `bySource?`, `dateRange?`, `timezone?` | The dashboard's own filter for each source named, its dates and its zone; null takes one out. |
| `ext.set`, `ext.remove` | `app`, `v`, `edit` or `app` | An app's own data on the document, edited key by key. |
| `lock.set`, `lock.remove` | `entry` or `id` | Changes the lock; needs `manage`. |

A widget's query (`widget.add`, `widget.setQuery`) is stored with an id on every entry, every
order entry and every node of its filters, so a later edit addresses each by id. Whoever writes
one may leave out what has one obvious value, and it is filled in as the command is read:

- `kind`, since there is one.
- An entry's `id`: a measure, dimension or calc with none is given its position's (`m1`, `d2`,
  `c1`), the id its column has in an answer.
- An order entry's `id` and a filter node's: the first free one of its own (`o1`, `f1`).
- `filters`, or a measure's `filter`, as a list of conditions, which is all of them.

What is written is kept: an id you give stays, and `order`, `rankBy` and a formula's `ref` name
an entry by its id. So the question `/query/run` answered can be stored as it was asked. A
data page's widget is read the same way.

A widget's options are checked with its kind's own schema ([a widget of your own](react.md#a-widget-of-your-own))
when an edit changes them. Moving, renaming, copying or removing a widget checks nothing of it, so
one whose kind the server no longer knows can still be moved or taken off.

A draft write can name the draft’s `generation` as `expectedGeneration`. A draft increments
this value when it reopens, even if its revision starts again at zero. If Apply, Undo,
Rebase, Publish or Discard names an older generation, the server refuses the write.
Apply checks the generation before acknowledging commands. A retry within the same generation can acknowledge its
original commands after the revision has advanced.

Clients can discover the field in the body schemas at `/meta/schemas` or use the optional
`guardedDraftWrites: true` capability in draft responses. Preview also returns the generation
that it reviewed. The visual editor sends the captured generation when its server supports
it. Callers that omit the generation and older servers use revision-only checks.

Give a publish a `requestId` that names the draft at its revision (the React client uses
`author:generation:revision`), so a retried publish returns the version it made.

Every draft answer carries `changes` (what it changes from where it started, as a person
reads it: widgets added, removed, edited or moved; the title; a filter; the lock) and `steps`
(how many edits Undo can step back through).

`/dashboards/draft/undo` steps back `count` edits at once (one when left out), and with
`published: <version>` takes back the caller's own last publish: it opens a draft without its last
edits, on that version. `/dashboards/draft/steps` lists the steps there are, oldest first, each
with its commands and, where an agent made it for the person, `by`. A draft whose stored edits
the server cannot read answers `DRAFT_UNREADABLE`: it can be discarded, and nothing else.

## Review before publish

A client publishes in three steps, and so can a script or an agent:

1. `POST /dashboards/draft/preview` shows what would go live, on the current version.
2. When `refused` is not empty, `POST /dashboards/draft/rebase` drops each of those changes or
   puts its widget back. `clashes` lists what both this draft and a newer version changed, each with
   what it `was`, `yours` and `theirs`; publishing keeps yours, and `theirs: [at, …]` in a rebase takes
   the newer version's.
3. `POST /dashboards/draft/publish` with the preview's `head`. If someone published in
   between, the answer is `HEAD_MOVED` and nothing went live; preview again.

## Agents

The whole loop, as an agent runs it (each answer gives the revision the next call names):

```ts
// Typed from the server: createDashboardsClient<typeof dashboards>(); or fetch with the agent's credentials.
const call = client.call;

const { bodies } = await client.schemas(); // JSON Schema per endpoint, for tool definitions
const made = await call("/dashboards/new", { title: "Weekly ops", requestId: crypto.randomUUID() });
let draft = made;
draft = (await call("/dashboards/draft/apply", {
	dashboardId: made.dashboardId,
	expectedRevision: draft.revision,
	commands: [{ commandId: crypto.randomUUID(), type: "tab.add", id: "detail", title: "Detail" }],
})).draft;
const preview = await call("/dashboards/draft/preview", { dashboardId: made.dashboardId });
await call("/dashboards/draft/publish", {
	dashboardId: made.dashboardId,
	expectedRevision: preview.revision,
	requestId: crypto.randomUUID(),
	head: preview.head,
});
```

A host marks an agent in its viewer: `agent: { for: "<person's id>" }`. The agent edits and
publishes like anyone else, with whatever the host's `can` grants it, and every query it adds
is checked against that access. It keeps one draft per dashboard for each person it acts for.
With `forPerson: true` on Start, Apply and Steps it works on the open draft of that person instead: they see
its edits on the page as it makes them, and can undo them; publishing stays theirs. History records it as the author with `kind: "agent"`.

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
- **Sensitive members** are refused on every path unless `access.sensitive` says yes: a member
  marked `sensitive`, and every other member that shows the same column
  ([concepts](concepts.md#sensitive-columns)). Read any way: grouped by, filtered by, ordered
  by, measured, listed, drilled, or built into a draft.
- **The reader's own access.** With `access.everyRead: true`, every read by reference (a tile,
  its records, a filter's list, a drill, an agent's `open`) needs `view` on each source and
  member for the person reading, as a free query does
  ([concepts](concepts.md#the-readers-own-access)). Without it they need `view` on the
  dashboard alone.
- **Only declared members are asked about.** `can` and `sensitive` are asked about sources and
  members of your model by their own source's id, never about a field a drill adds (`dd_...`)
  or a joined spelling (`task.team.name` is asked as `team.name`), on every path: reads,
  `/meta/values`, and edits to a draft.
- **A commit is checked when it is made.** A publish, a rebase, a restore and a copy check
  what they commit under the caller's access as it is then
  ([concepts](concepts.md#edits-and-what-they-commit)).
- **Origin.** A POST whose `Origin` is neither the server's nor in `trustedOrigins` is a 403,
  so another site cannot drive a signed-in viewer's session.
- **Deadline.** Each query runs under `query.deadlineMs` (default 15 s); past it is a 504
  (`QUERY_TIMEOUT`).
- **Concurrency.** A stream runs at most `query.concurrency` tiles or queries at once (default
  6), each on its own connection when the source runs transactions; the rest start as those
  finish, and each answer is a line as soon as it is ready. Tiles named in `after` run at most
  three at a time and never before those in `tiles`. See [Loading a dashboard](quick-start.md#loading-a-dashboard) for
  connection limits and request-local grouped read sharing.
- **Errors** are `{ error: { code, message, issues? } }`, with codes from `docs/errors.md`. In a
  stream, a tile or query that fails is its own line (`{ i, ok: false, error }`), the others
  still answer, and the stream ends with `{ done: true }` as it always does. That holds for a
  refusal, which says its own code, and for a failure the library did not expect, such as a
  statement the database refuses: its line says `INTERNAL`, as the same tile asked for alone
  answers 500 `INTERNAL`, and the failure itself goes to `onError`, never into the line. A
  stream that ends without `{ done: true }` was cut off on the way.

- **Asked once.** In one request the viewer, the context, the document and each different
  question to `access` are asked for once, and equal chart reads run once. Nothing is kept for the
  next request. The check before a change is saved asks again.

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
`derive-dashboards/core`: the server is checked against it, and the React client is written
from it.

## Answers a client can trust

Every answer carries `dd-contract`, the fingerprint of the compatible answer shapes
(`CONTRACT_VERSION`). Optional capabilities that older readers already accept as extra keys
can use the existing fingerprint. The contract test names those fields explicitly. A client from another release refuses an answer that carries a different
one (`CONTRACT_MISMATCH`, "reload the page") instead of reading a shape it does not know. An
answer with no fingerprint is refused the same way unless the client checks answers with
schemas (below), so a proxy that strips the header, or a cross-origin server that does not
expose it (`Access-Control-Expose-Headers: dd-contract`), cannot turn the check off silently.

To also check every answer's shape, give the client the schemas:

```ts
import { answerSchemas, tileLineSchema } from "derive-dashboards/core/schema";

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
An `after` hook also gets the answer as `ctx.result` (not for streamed answers), so a host can
act on what happened: log which version an agent published, tell a channel. `ctx.path` is
the endpoint's path. An opening runs its own hooks and those of each part it answers
(`/dashboards/get`, `/dashboards/tiles`, `/meta`), each with that part's path; `ctx.request` is
the one request the page sent.

```ts
const audit: DashPlugin = {
	id: "audit",
	version: "1.0.0",
	hooks: {
		after: [
			{
				matcher: (path) => path === "/dashboards/draft/publish",
				handler: ({ principal, result }) => {
					const who = principal?.channel === "user" ? principal.viewer : undefined;
					if (who?.agent !== undefined) notify(`${who.id} published`, result);
				},
			},
		],
	},
};
```

## The result cache

Off unless `cache` is given. An answer is keyed by the bound query, the lock and required
filters, every source's bound row policy for the viewer, the calendar, the row cap, and an
epoch per source it can depend on (what it reads, what its lock is on, and their `via`
parents). It is fresh for `cache.ttl` seconds and, with `staleTtl`, served stale while one
refresh runs. Equal requests in flight share one computation. After a write, call
`api.cache.invalidate({ tenant, sources })`; it bumps those epochs, so older answers are never
read again. Publishing or restoring a dashboard never clears it: an answer is keyed by the
question itself, so a changed widget asks a new one. Entries live in `secondaryStorage` when
given, otherwise in the process.

A range that includes the current unit is resolved from now floored to `cache.quantum`
seconds (a whole number, 1 or more; default 60): the cache keys the answer by that same
instant, so equal requests within one quantum bind the same range and share one answer. Near
a unit's start the unit before stays current until its quantum ends. Every answer's receipt says
`cache: "hit" | "stale" | "miss" | "off"`.
