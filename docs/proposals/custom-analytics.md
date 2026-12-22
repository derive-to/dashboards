# Custom analytics with Derive Dashboards

> **Implementation update.** The [React helper](../react.md#several-saved-answers-in-one-react-widget) and [local example](../../examples/cutback/README.md) implement the required-query case. This proposal describes the earlier baseline. Optional detail still uses a separate tile.

**Proposal for maintainers.** Baseline 0.46.0 at `5b259bf1`. No new API, document format
or dependency is required to start. [Cutback acceptance plan](cutback.md) ·
[Runnable example](cutback-reads.md) · [Current React API](../react.md).

## The decision

Support both directions of embedding. A product team can put a custom component inside a
Derive dashboard, or put Derive answers and individual tiles inside a page it designs.
Changing who owns the layout should never force a team to fork the definition of a metric.

The first deliverable is a working recipe against the public package. Keep the React components
in the application. Change the library only where the recipe makes an ordinary product team
duplicate a rule that Derive already owns.

### The first choice is who owns the question

Consider an app with 8 Daily and 15 Free Play starts. A viewer selects Daily on a dashboard.
A custom chart wants the total and a breakdown. In the [fixture](cutback-reads.md) the saved
widget's two queries return 8 and [3, 5]. Calling `client.queryRun(main)` with the same measure
returns 23. Both reads use the semantic model. Only one was asked about that dashboard.

Before writing React, decide whether the answer belongs to a saved widget or to the application.
That decision is independent of whether Derive draws anything.

| What the developer wants | Start with | Who owns the interaction |
| --- | --- | --- |
| An existing chart on a product page | `DashboardTile` with dashboard and widget IDs, `picks` and `refreshKey` | Host places it. Derive handles the tile and its drill. |
| A new drawing of one saved answer | Register a kind and a `TileRenderer` | Derive owns the frame, request and editing. Host draws the answer. |
| Several existing tiles in a custom layout | Compose `DashboardTile`s. For a shared tab read use `useBoard` or `useDashboard` with `useTiles`. | Host owns layout. Reuse the board lifecycle where possible. |
| One panel with several saved answers | In a host-owned page, request named queries with `client.tiles`. Try separate ordinary widgets first. | Host associates results, controls disclosure and handles stream state. |
| An analytic anywhere, with no saved dashboard | A typed model query and `client.queryRun` | Host supplies dates, filters, refresh, cache and cancellation. |
| Static explanatory content | A renderer marked `drawsItself` | Host owns it entirely. Derive skips the data read and frame. |

The final row is a poor default for analytical components. A renderer fetching its own numbers
must otherwise recreate the very behavior the author expects the dashboard to supply.

## Developer walkthrough

### Start with a standalone question

Write a query once, next to the feature that needs it. Use a type-only reference to the
application's model so the browser bundle need not contain the model's SQL. The following
fragment assumes the fixture's `model` is in scope. The host's existing data loader supplies
the abort signal.

```ts
import type { TypedQuery } from 'derive-dashboards/core';
import type { DashboardsClient } from 'derive-dashboards/react';

const daily = {
  kind: 'aggregate', source: 'plays',
  measures: [{ id: 'm1', measure: 'plays.starts' }],
  filters: { member: 'plays.mode', op: 'equals', values: ['daily'] },
} satisfies TypedQuery<typeof model>;

export function loadDaily(client: DashboardsClient, signal: AbortSignal) {
  return client.queryRun(daily, signal);
}
```

Inside a provider, get the context-bound client from `useDashboards()`. A free query needs
view permission for what it reads. It has no saved widget from which to obtain picks, locked
filters, draft or version. Make mandatory limits part of the server's access rules. Never
reissue a refused saved read as a free query.

Use the full answer until the component boundary. Check status, readability and expected
columns before rendering. Match columns by meaning, including role and member. Where a measure
appears twice with different filters, resolve the stored entry IDs with `answerIds(widget)`
for main or `entryAliases(query)` for a named query. Verify the resulting columns. Preserve
exact numeric cells, nulls, warnings, time metadata and receipts. Format for the viewer at
the last step. A convenience object made from display labels cannot carry this contract.

### Make a saved question look like the product

For the Daily vs Free Play panel, start with one saved answer containing both modes. Draw
the comparison and overlap inside one component. The selected row, hover state and disclosure
are ordinary React state. No additional endpoint or inter-widget event system is needed.

1. Give the kind a stable ID, for example `mode-comparison`. Supply it to `defineDashboard`
   and `deriveDashboards` through `widgetKinds`. Store the semantic query in `queries.main`.
2. Register the same ID in the provider's `renderers` alongside `CHARTS_RENDERERS`. Make
   the body usable independently of Derive. A thin renderer adapts `TileRendererProps` to it.
3. Specify the fields the body needs in application code. Validate the *answer*, including
   cardinality. An editor can remove a measure or change a grouping. Show which field is
   missing and how to restore it. Fall back to an appropriate table only for readable data.
4. Use `fitted(fit)` for content height, the supplied locale and zone for formatting, and
   stable series colors. Use the supplied drill only on marks with a real row and entry.
   An overlap computed from several rows has no single row to drill into.
5. A component can travel with a saved dashboard by kind and JSON settings. Every host
   opening it must install the matching renderer. A missing kind gets an explicit unavailable
   state. A dashboard document or agent may select installed code, never provide executable code.

The editor already lists registered renderers. It edits the main query and preserves other
queries and host fields. A kind name alone cannot express which measures it accepts. Keep
specialized configuration in code initially. Expose a kind to nontechnical authors only after
testing incompatible choices, previews, copy, undo, publish and reopen.

### Add a second answer only when it buys something

A metric strip and chart can often use one time query with several measures and
`time.whole: true`. Change the visible measure locally. The whole is computed for the
range independently of the displayed points. This works when the source can compute both.
It cannot reconstruct a distinct population from counts that already lost identity.

If the summary and trend require different sources, first try two widgets sharing a
control. Use `also` for equivalent fields on other sources. Check coverage when a pick
doesn't apply. If the question still needs two reads in one surface, the
[stream example](cutback-reads.md) requests both by name. Ask for optional detail only on
expansion. Never request the same main answer from both the renderer and the host.

**Current boundary.** The normal React renderer receives one answer. `useTiles` indexes
the tab's results by widget ID. A host with the current document and picks can use the
lower-level stream. A renderer inside the stock editor should not reconstruct its parent
board from the URL, reach into private contexts or assume it is looking at the published
version. For that case prefer one answer, separate tiles or a host-owned page today.

## Behavioral contract for the host recipe

| Situation | Required behavior |
| --- | --- |
| Initial load | Show a loading state. A complete empty result, a null metric and a refused read have different meanings. |
| Change a local selection | Switching among measures already present, hover and focus issue no requests. Keep selection stable through refresh when still valid. |
| Change a semantic filter | Use the board's picks for saved reads. Supply explicit filters for free queries. Do not present a filter as applied to an unaffected source. |
| Refresh or change period | Cancel superseded requests and discard late results even after abort. Never combine an old numerator with a new denominator. |
| Same-view refresh fails | Retain the last complete comparable group with its timestamp and a visible stale state. Offer retry. |
| Viewer, access or context changes | Clear previous results immediately. Scope caches to the viewer, client and context. No stale fallback across access boundaries. |
| Optional detail fails | Keep a valid summary. Show the refusal in the detail and retry it independently. A missing required answer blocks the comparison. |
| Draft, preview or version change | Preserve the source of the read. On a version conflict reload the document and re-resolve the queries. Do not silently read latest in a historical preview. |
| Export or drill | Export the underlying answer with units and time scope. Identify computed annotations. Never imply a CSV of main includes companion queries. |
| Narrow screen | Preserve the comparison across columns. Provide keyboard and touch alternatives for hover and mark selection. |

Prefer the existing hooks for the above. If the host manages a stream, match each line by
request index. Handle per-line errors and request failures separately. A stream ending before
`done` is incomplete. Group reads by document version or draft, viewer context, picks, query
and refresh generation. A shared request pins the document and time of evaluation. Database
snapshot consistency still depends on the connection. Cutback must identify the capture
used for related results or return them together from one immutable snapshot.

## When would we add an API?

Start with the smallest host implementation and record where it repeats library logic.
The pilot should answer the following questions.

| Candidate | Existing path to exhaust | Evidence that would justify a change |
| --- | --- | --- |
| Named companion answers in a renderer | One answer with several measures, whole data, separate tiles, then host stream | An editable widget requires multiple queries and cannot preserve draft, picks and refresh without a second board lifecycle. |
| Headless query hook | `TypedQuery`, bound client, existing application loader | Two independent hosts duplicate cancellation, stale-result handling or exact cell adaptation, with a failing example of drift. |
| Widget settings and data requirements | Registered kinds, `display`, main query builder, host validation | A nondeveloper needs to author a second reusable kind and cannot choose compatible fields or understand a failed preview. |
| Shared interaction state | Controlled picks, URL view, React state in the nearest common owner | Independently arranged widgets need a shared selection that is neither a filter nor a local presentation choice. |
| Aggregation constraints | Correctly shaped sources, distinct counts where available, explicit eligible measures, scoped reads | A valid editor action can still produce a plausible but false total. Treat this as model correctness independently of React. |

If companion answers earn their place, prefer an **opt-in extension of the existing tile
read**. Keep `main` and current single-answer renderer props working. Let a trusted renderer
declare required and deferred query names. Reuse the existing stream, reject missing names
locally to that widget, and preserve per-answer status, provenance and drill origin. Test
preview, export, preloading and local answers before promising parity. No automatic reads of
every stored query. No second query language, generic state store or dynamic code loader.

## How to decide whether the pilot worked

A developer should be able to start with an app-owned comparison, embed the same body in
a saved dashboard, and put that tile back on a product page without rewriting the measure,
adding an API route or importing private modules. Run the [acceptance cases](cutback.md)
and report the public imports, host glue, requests per interaction and remaining duplicate
rules. If the existing paths pass, ship examples and documentation. Any library change gets
a separate proposal tied to the smallest failing case.

### Implementation references

- [Widget document](../../packages/core/src/document/types.ts), [typed queries and controls](../../packages/core/src/query/types.ts)
- [Free execution](../../packages/derive-dashboards/src/endpoints/query.ts) and [saved tile composition](../../packages/derive-dashboards/src/tiles.ts)
- [Renderer contract](../../packages/react/src/renderers/props.ts), [builder](../../packages/react/src/builder/WidgetBuilder.tsx), [standalone tile](../../packages/react/src/drill/DashboardTile.tsx)
- [React client](../../packages/react/src/client.ts), [tab reads](../../packages/react/src/useTiles.ts), [stream protocol](../../packages/core/src/types/api.ts)
