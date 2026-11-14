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

The agent acts for its person: the viewer is marked `agent: { for: viewer.id }` (unless you
marked it already), so its edits are its own draft, separate from the person's, and history
says an agent made them. Tenancy, row rules and your `can` apply to every call, as in the app.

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

A server that runs model-written code (Sift's `execute`, Cloudflare's Code Mode) needs no tool:
call the server directly as the viewer from the code it runs.

```ts
await dashboards.call("/query/run", { body: { query }, viewer });
dashboards.routes; // every path and method, the library's and each plugin's
```

`dashboards.api.<endpoint>({ body, viewer })` is the same call by name.
