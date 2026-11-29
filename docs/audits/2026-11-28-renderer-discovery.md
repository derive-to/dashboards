# Renderer discovery audit

[PR #109](https://github.com/derive-to/dashboards/pull/109) adds the renderer IDs
to the existing agent schema endpoint. The audit uses library main at
`80851e9ec8dedba132164ed51455e4ce1c137cdc` and the rubric at blob
`73be5c34a1058a33233b1804c22774a4bbef3141`.

## Reviews

| Area | Initial score | Finding or evidence limit |
| --- | ---: | --- |
| Engineering | 90 | Live endpoint. No full gates or proof run. |
| Developer experience | 80 | Build and docs inspected. No clean consumer install or framework matrix. |
| UX | 80 | Local Acme browser and metadata. No full visual or accessibility matrix. |
| Performance | 80 | Scoped schema timing. No full surface or comparable benchmark. |
| Specification | 94 | React and Vue could disagree in a mixed Acme build. |
| Security | No finding | Scoped source review and a live signed-out check. |
| Simplicity | 80 | One registration serves React and the manifest. Vue supplies its own defaults. |
| Genericness | 80 | Open kind IDs and optional host configuration. Initial reviewer did not run custom kinds. |

The independent reviews graded `24c5c239a2f4f15199a67b2a006ea2af02a319e1`.
Claude was signed out. Terra ran engineering and developer experience. Sol ran spec.
The scores reflect the scope and available evidence. No reviewer reported a blocker.

## Finding and fix

A reduced React build advertised its own chart set while Vue still offered nine.
In `d9540ca7add6b7ee9657914ae208a80558d55040`, Vite emits the list only when
all pages in that build agree. A single React destination can still declare its own set.
Sol confirmed the fix on the full, reduced, and mixed builds and regraded the scoped spec
at 100. Acme loads the manifest at startup, so restart its server after a web rebuild.

## Local verification

Build the workspace, then build and start Acme with
`pnpm --filter example-acme build:web` and `pnpm --filter example-acme serve`.
Use Acme's seeded PGlite database and the sample account switcher.

| Case | Input | Observed |
| --- | --- | --- |
| Full kit | Open Workload and the widget picker in React and Vue as Ada. | Nine choices in each picker. The signed-in schema lists the same nine. |
| Agent tool | Call `dashboards_api` on `/meta/schemas`. | The complete list appears before the 20,000-character text cutoff. Structured results preserve it. Unknown omits the field. Empty stays empty. |
| Custom kit | Use the default renderers plus line, bar, and one custom key in a React-only scratch build. Remove the custom key and rebuild. | Schema and picker show six kinds, then five. The prior Workload document still opens and explains its unavailable heatmap. |
| Mixed kit | Build that reduced React map alongside Vue's default map. | The completed build has no manifest. The signed-in server response omits the list. |
| Agent draft | Add the Workload query and heatmap to a new draft as the sample agent. | Preview reports heatmap. The tile response returns 156 cells. The same agent draws the chart in Aside. |
| Access | Read the schema signed out. Create a draft as Grace. Open the agent draft as Ada. | HTTP 401, 403, and 404 respectively. |

Thirty local schema requests per condition returned median 16–18 ms with and
without the field. The nine-ID field added 93 response bytes. This is a local
schema timing. The small sample supports no authoring speed claim.

## Repeat the simplicity and genericness review

1. Follow the renderer choice from registration through build, HTTP, MCP, and the
   existing draft command. Count the declarations a host must maintain.
2. Try a full kit, a reduced kit, and a host-defined kind. Then remove the custom
   kind and try a build with two different destinations.
3. Verify omission for an unknown destination. Open an old document and check
   that the viewer rules still govern reads and writes.

The [visual engineering plan and local captures](https://derive.to/artifacts/what-derive-dashboards-should-take-from-openui-cw1ict23)
show the renderer contract and the dogfood evidence.

## Follow-up local stress pass

The follow-up uses the same Acme seed and a disposable database. It runs
through the real HTTP endpoints and Aside.

| Scenario | Observed |
| --- | --- |
| Retry create, apply, and publish | The dashboard ID, draft revision, and published version stay the same. |
| Repeat a command ID in a two-command batch | The entire batch fails. The draft title and revision stay the same. |
| Switch accounts during an edit | Grace sees the published chart. Hal cannot see the Acme dashboard. The research agent can resume its own draft. |
| Race two publishes from the same preview | One succeeds. The other gets `HEAD_MOVED`. Previewing again and publishing retains both edits. |
| Remove a chart kit with a private draft open | After restart, the new list omits heatmap. The saved tile, query, and private draft survive. Switching the draft to table preserves all 156 rows. |
| Delete a tile while another editor changes it | The later publish is refused. Restoring the tile into the draft, reviewing, and publishing succeeds. |
| Reopen history after the kit change | The old version reports the missing heatmap. The current version draws the table. |
| Start with a truncated manifest, a blank ID, or the wrong value type | The old sample crashed on a truncated file. The fix omits discovery and logs a warning. Workload still opens and draws the heatmap. |
| Start with no manifest, an explicit empty list, or repeated and custom IDs | No file omits the list. An empty list stays empty. A valid list is sorted and deduplicated. |

Replacing Acme's web files while the server is running keeps the manifest from
the old build in memory. Restart the server with the web build to refresh it.
