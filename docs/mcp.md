# Dashboards in your MCP server

Two tools put your dashboards and data in front of any agent: Claude, ChatGPT, Cursor or your
own. They go into the MCP server you already run, beside your own tools, and every call runs as
the signed-in person, so an agent sees and changes only what that person may.

| Tool | Does | Hints |
| --- | --- | --- |
| `dashboards_query` | Reads. `describe` (what can be asked), `ask` (a question), `rows` (the records behind it), `list` (dashboards), `open` (one dashboard, every tile answered). | Read only, so clients can run it without asking. |
| `dashboards_api` | Any endpoint by path, plugins' included: making and editing dashboards, publishing, history. | Writes. Edits go to the agent's own draft; nothing is live until it publishes. |

Two, not one, so that a client can let questions run freely and still ask before a change; and
two, not twenty, because every tool costs context in every conversation.

## Add them to your server

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { addDashboardTools } from "derive-dashboards/mcp";
import { dashboards } from "./dashboards"; // your deriveDashboards(...)

const server = new McpServer({ name: "acme", version: "1.0.0" });
// ...your own tools...

addDashboardTools(server, dashboards, {
	// Who is calling, from your MCP auth. null refuses the call.
	viewer: (extra) => viewerFromToken(extra.authInfo),
	// Optional: a link to each dashboard the agent opens.
	linkFor: (id) => `https://app.acme.com/dashboards/${id}`,
});
```

Options: `prefix` (default `dashboards_`) renames both; `api: false` leaves out
`dashboards_api`, so agents can read but never change anything.

`viewer` is typed from your model, as `deriveDashboards`'s own is: with tenant keys, a viewer
without each does not compile. `onError` receives anything unexpected; the model reads only
`INTERNAL`, never a database's own message.

The agent acts for its person: it keeps the person's id, so tenancy, row rules and your `can`
judge it exactly as that person, and it is marked `agent: { for: viewer.id }`, so its edits are
its own draft, separate from the person's, and history says an agent made them. Every MCP client
a person uses shares that one agent draft; to tell clients apart, return a viewer already marked
as an agent (`{ ...person, agent: { for: person.id } }` with an id of the client's), and
remember your row rules then see that id.

Every op calls the endpoints a person's page calls, so an agent reads exactly what its person
may: `describe` lists the fields `can` and `sensitive` allow them, `ask` and `rows` are free
queries, and `open` runs each tile by reference. A [sensitive column](concepts.md#sensitive-columns)
is refused the agent wherever its person is refused it, whichever field reads it; `open` then
answers the other tiles and says why that one has no answer. Where people in different roles
open the same dashboards, set [`access.everyRead`](concepts.md#the-readers-own-access): without
it `open`, like the page, shows a dashboard's own tiles to whoever may view the dashboard.

An agent can tell "not allowed" from "does not exist". `describe` lists what its person may
read, so a member they may not read is not in it; asked for all the same, by its id
(`sale.total`) or its short name (`total`), `ask` and `rows` answer `FORBIDDEN`, naming the
member, exactly as the HTTP endpoint does. A name that is no member answers `QUERY_INVALID`
with the names that would work. A refusal that no other input would fix (`FORBIDDEN`, or not
signed in) comes without the advice to fix the input and call again.

## Choose a chart for the host

Before adding a widget or changing its kind, call `dashboards_api` with `{ "path": "/meta/schemas" }`.
If present, `rendererKinds` lists the kinds the paired dashboard UI draws. If the requested kind
is absent from the list, offer a supported kind before editing. If the entire field is absent,
ask which UI will draw the dashboard or use a kind documented for it.

To expose the list, derive the keys from the same renderer map the browser uses, including the
provider's defaults. Pass the list as `rendererKinds` to `deriveDashboards`. Ship the list with
the corresponding web build. If your server has no single known renderer set, omit the option.
See [the Acme example](../examples/acme/vite.config.ts) for a build that emits the list.

The keys describe which renderers the browser has. The viewer's access checks still apply to
queries and edits. Consult the existing display schemas for chart options.

## Calls, one per `op`

```json
{ "op": "describe" }
{ "op": "describe", "source": "order" }
{ "op": "ask", "query": { "source": "order", "measures": [{ "measure": "Revenue" }], "dimensions": [{ "member": "status" }], "time": { "dimension": "createdAt", "range": { "last": 30, "unit": "day", "includeCurrent": true } } } }
{ "op": "rows", "query": { "source": "order", "measures": [{ "measure": "Revenue" }] }, "limit": 20 }
{ "op": "rows", "drill": { "origin": { "kind": "query", "query": { ... } }, "execution": "...", "path": ["..."], "view": { "by": "items" } }, "after": "..." }
{ "op": "list" }
{ "op": "open", "dashboard": "Sales overview", "filters": { "status": { "op": "equals", "values": ["open"] } } }
```

`rows` with a `drill` lists the rows behind one mark: take `origin`, `execution` and a selection
from the `drill` of an answer the agent was given (`ask`, or a tile of `open`). It runs the same
drill a person opens, with the same checks, and each row carries its link in your app when the
server's `itemLinks` (or the tools' own `itemLinks` option) gives a template for its source.

A question's measures, dimensions and calcs need no ids. Any ids given (`"revenue"`, `"m0"`) are
renumbered by position, `m1`, `d1`, `c1`…, and a reference to one (`order`, `rankBy`, a formula's
`ref`) follows it. Two entries given one id are refused at both, never guessed between, and a
reference to an id no entry has is refused at its path, naming the ids there are.

A question's `filters`, or a measure's `filter`, may be a list of conditions, which is all of
them (`{ "all": [...] }`), and a condition whose `op` is `set` or `notSet` needs no `values`.

A widget's query is written the same way where `dashboards_api` stores one (`widget.add`,
`widget.setQuery`): `kind` and every `id` may be left out, and `filters` may be a list. Each id
left out is filled in as the command is read ([Draft commands](endpoints.md#draft-commands)), so
a question that answered well can be saved as it was asked. Two things differ from a question:
ids given are kept as written, not renumbered, and a source, measure or field is named by its
id (`task.count`), not its label.

A field the tool does not take is refused by name, with the field it most likely meant, so
`dashboardId` in place of `dashboard` says `Did you mean "dashboard"?` rather than opening
nothing. `dashboards_api` takes `{ "path": "/dashboards/draft/apply",
"body": { ... } }`, any path the server answers.

## What an agent sees

Questions name sources, measures and fields by id or by label: `{ measure: "Tasks" }` and
`{ member: "status" }` work as well as `task.count`. A name that matches nothing is refused with
the names that would work:

```text
QUERY_INVALID: There is no measure "Revenue". Use one of: Tasks (task.count).
```

Answers are a short Markdown table for the model (30 rows at most, the rest counted) and the
whole answer as structured content, for a client that charts it.

## Without MCP, or with your own code mode

`dashboardTools(dashboards, options)` gives the same two tools as plain data, for the Vercel AI
SDK, Mastra or the Claude Agent SDK: `{ name, title, description, inputSchema, annotations,
run(input, viewer) }`, with the input as a Zod schema.

A server that runs model-written code (Sift's `execute`, Cloudflare's Code Mode) needs no tool.
Hand the code a function your host code binds to the signed-in viewer, never `dashboards`
itself: code the model wrote must not be able to name another viewer, or another tenant's.

```ts
// Host code: the viewer is fixed here, from the session, before any model code runs.
const ask = (path: string, body: unknown) => dashboards.call(path, { body, viewer });
runModelCode({ dashboards: ask, routes: dashboards.routes });
```

`dashboards.api.<endpoint>({ body, viewer })` is the same call by name, for host code.

The same `ask` fills a [data page](pages.md): `fillPage(html, ask)` checks a report's charts,
runs their queries as that viewer and writes the answers into the page, so an agent's report
can be refreshed by a job with no model.
