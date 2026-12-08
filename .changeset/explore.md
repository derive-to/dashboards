---
"derive-dashboards": minor
---

Explore: a page to ask a new question on and keep the chart.

- `<Explore>` (React and Vue) asks the question as one sentence over its answer: "Show [Tasks] [by week] over the [last 90 days] split by [status]", then "Only [Status is Done] [+ Filter]". Each part in brackets is a button that opens a menu: the number (another, or none), in total or by a grain, the dates (quick ranges or Custom), what to split by (and a second field), each condition of the filter, and + Filter. The title follows the question until the person types one. The order of the sentence's parts is fixed; `messages` translates its words.
- Under the sentence, the answer is drawn by the renderers a tile uses, with only the kinds that fit the question, Chart or Table, CSV, Options (the time field and a comparison, sort, calculations, how it looks, a description) and steps to break it down ("By week", "By status"). One number is drawn large, with no kinds, Table or CSV. A kind that stops fitting gives way to the first that fits.
- Before a question the page lists every number the viewer may ask about, a column per source, with a search; `starts` adds charts to start from.
- **Add to dashboard** lists the viewer's dashboards, with a search and New dashboard; the chart goes into their draft and `onOpenDashboard(id, { widgetId })` opens it. **Copy link** and **Start over** sit beside it. Each refusal is said beside the dashboard picked. `<Explore>` takes the builder's `state`, or only a `chart`; `onStateChange` gives the chart each change makes as its second argument. `builder` passes the builder's own options through (`filters`, `extras`, `startRange` and the rest).
- `encodeExplore` and `decodeExplore` keep a chart in the address. The text is versioned by its first character and read back through the same schema as a draft's `widget.add`.
- `<Dashboard onExplore>` (`@explore` in Vue) gives each tile an Explore after Rows and CSV, where every source the tile reads is in the viewer's `/meta`. It opens the tile as a free query on the same numbers: the dashboard's filter, locks, picks and dates become the chart's own (`exploreFrom` in core). Every query of the tile is carried so. What cannot come along is named: a pick or a lock on another source, and a time zone of the dashboard's own. `ExploredFrom` names the dashboard and the tile (`dashboardTitle`, `widgetTitle`) for the page's "From Sales · the Revenue tile". **Save to tile** writes the chart back to the viewer's draft, leaving out what came from the dashboard.
- `<Dashboard startEditing inView>` opens a dashboard in edit mode with a tile in view, on the tab the tile is on.
- Saving a widget whose last display option was cleared now takes the old options off the tile, in edit mode and from Explore.
- The engine version changes (tile composition moved into shared helpers), so cached answers from the earlier version are not reused.
