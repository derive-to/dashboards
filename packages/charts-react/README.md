# @derive-to/dashboards-charts-react

React for the Derive Dashboards charts (`@derive-to/dashboards-charts`). Published as
`derive-dashboards/charts-react`, with its stylesheet at `derive-dashboards/charts-react/chart.css`.

| Export | What it is |
| --- | --- |
| `Chart`, `ChartProps` | Draws a scene from any chart kind: it measures its box, writes the picture as one SVG string (the same markup a server renders), and adds hover, a tooltip, keyboard steps and a hidden table for screen readers. `onSelect(stop, item)` makes its values open something: a click selects the value nearest the pointer, among all of the stop's values; with the keyboard, the arrow keys across the way the stops run choose a value of the stop (up and down where the stops run across the chart, as over time; left and right where they run down it, as a dumbbell's rows of where it was and where it is) and Enter selects it, so the keyboard reaches every value a click can. An item that says what its stop is rather than giving it a value (`HoverItem.describes`: a swarm point's group) is a column of the table and is read with its stop, but neither a key nor a click chooses it. `selectable(stop, item)` says which values open: a click on one that does not does nothing, and the tooltip's `hint` and the pointer cursor show only while the value under the pointer opens. What a screen reader hears is separate from what the tooltip shows: `spoken(stop, item)` names a value that opens, and `instruction` says how to move through the chart's values that open, and describes the chart only when some value opens. `caption` captions the hidden table, which mounts one page of at most 512 cells and writes the values of that page only, so a chart of 10,000 buckets costs one page to draw or redraw. The live text a key reads out at a stop is that stop's row of the table: every column of it that applies to the stop (a stop may say which do, `HoverStop.applies`: a flow's path has no share of all, and its cell is blank), `noValue` beside one with no value there (the words' `unvalued`, "no value", when `noValue` is left out), and the spoken form of a value that opens last, after every value. A value a key chooses within the stop is read with the stop's name, so no value is heard with no mark named ("Missing features, Share of total 26%"). `noValue` fills a cell a stop has no value for, and is what the tooltip and the screen reader say at a stop with no value, which the keyboard still stops at (the pointer lights nothing there). `children` are shown under the picture, inside the chart's box (a tile's note): a measured chart draws its picture in the room they leave, and a fixed `height` is the picture's own, the box growing past it to hold them. |
| `answerRows`, `answerStack`, `answerFlow`, `answerSwarm`, `measureOf` (and `AnswerOf`, `RowsOf`, `AnswerRows`, `AnswerStack`, `AnswerFlow`, `AnswerNode`, `AnswerSwarm`, `RowAt`) | For a renderer of your own that draws a kind no tile draws (a treemap, a stack, a flow, a swarm). Each reads a renderer's `{ answer, locale, messages, timeZone, slots }` by the rules the built-in tiles read theirs by (a value of a field named as the tile names it and keyed by its raw cell, Other where a limit folded it, the answer's own text for a value) and gives the kind's data, its `measure`, and `rowAt(stop, item)`, the answer's row behind a mark, with the arguments `Chart`'s `onSelect` gives, for `drill`. `answerRows` reads a field and a value as rows of one value a category for `partsChart` or `treemapChart`, by the rule the bar tile reads its bars by (one value column, or a split's parts summed where they add up, else its first part); of several values it draws the first, or the one `value` names by its column's id (`value: "m2"`), and names the others in `unused` (each column's `id` and `label`). `answerStack` reads two fields and a value as `stackChart`'s data, through `stackOf`; `answerFlow` two fields (from, to) and a value as `flowChart`'s links and nodes, every node named (`AnswerNode`); `answerSwarm` a field of points and a value, and a field of groups and a value of sizes when the answer has them, as `swarmChart`'s points and its `size` measure. A category of a parts chart and a part of a stack take their palette place from the dashboard's book (`slots`), as a built-in tile split by that field does, so a value wears one colour on every tile. `measureOf(column, format)` is a column's measure: its text, its ticks, whether its values add up (`additive`, from core's `addsUp`). What is no answer, no column, or an answer of another shape is refused with a `ChartInputError` that names what is missing and what there is. Examples are in `docs/react.md`, Parts, stacks, treemaps, flows and swarms. |
| `LineTile`, `BarTile`, `AreaTile`, `MultiplesTile`, `HeatmapTile`, `FunnelTile`, `NumberTile`, `PartsTile`, `CalendarTile`, `SlopeTile`, `IntervalTile`, `DensityTile`, `ScatterTile`, `ChordTile`, `LoomTile`, `CHARTS_RENDERERS` | Tiles that turn a dashboard answer into a chart, one for each kind of widget in `CHARTS_RENDERERS` (`line`, `bar`, `area`, `multiples`, `heatmap`, `funnel`, `number`, `parts`, `calendar`, `slope`, `interval`, `density`, `scatter`, `chord`, `loom`; what each draws is in `docs/react.md`, Charts). The line and bar tiles are drop-in beside the Recharts ones: `<DashboardsProvider renderers={CHARTS_RENDERERS}>`. Each tile is its own module and imports only its own kind of chart, so a host that names the tiles it uses (`renderers={{ line: LineTile }}`) bundles only those; `CHARTS_RENDERERS` brings them all. A click, or Enter on the value the keyboard chose (up and down choose a value of a stop over time; a bar by category holds one), opens the row behind that value: one series' row at that point. A value opens only where the dashboards' drill opens its row (`drill.props`), as on the Recharts tiles; a row the server sealed closed offers nothing. They say it in the dashboards' own words, as the Recharts tiles do: the tooltip shows `drillHint`, a screen reader hears a value that opens as the chart names it (its label and value, as the tooltip and the table say them), in the dashboards' word for a mark that opens (`drillMark`), and, when some value opens, the chart's `chartPoints`; a missing value reads `noValue`. What a tile does not draw is named in a note under the picture, inside the chart's box: the first few by name, the rest counted. What the picture itself had no room for (rows past the last that fit, a series with no panel) is named where it would have gone, in the same words (`notDrawn`, `moreRows`). |

For a line with end labels, `<Chart draw={draw} onSeriesSelect={(key) => openTrend(key)} />`
passes the selected series key to the host. Keyboard users can select a point with the arrow keys and press Shift+Enter to open its series. A dashboard renderer for a split line can pass
that same key and its column ID to `drill?.openSeries?.(key, entry)` to open the whole period.

Include `chart.css` once for the tooltip, the focus ring and the colour of the words on a shaded cell, beside the dashboards'
`theme.css`. The ring is the theme's `--dd-accent`; on a page themed by the charts' `THEMES`
alone, which has none, it is the palette's first colour, at 3:1 or more on either theme's
surface. A chart wears the theme's names where the job is the same, so a host styles a
chart once, whichever kit draws it:

- its box is `dd-chart`, marked `data-drillable="true"` when some value of it opens, and
  `data-opens="true"` while the value under the pointer or the keyboard opens, which the pointer
  cursor follows. (The Recharts tiles mark a chart drillable whenever it has a drill, though
  every row of it be sealed closed; here the mark is true of the chart drawn.)
- its picture is `dd-chart-picture`;
- its note is `dd-chart-note`, inside the box under the picture, as the Recharts tiles keep it;
- its table is `dd-sr-only`.

Its rules are in the theme's `derive-dashboards` layer, so a host overrides them as it
overrides the theme.

The hidden table says what the picture shows: one row per period for small multiples, the two grid axes for heatmaps, and otherwise one row per stop and a column per value
(over time, per series, one with no value at any stop too, filled with `noValue`). Rows
there was no room to draw are not in it; the summary counts them ("30 rows, 3 shown"), as the
picture does. The summary names the chart around the table, so the table does not repeat it; a
tile captions it in the dashboards' own words (`messages.chartTable`), as the Recharts tiles do,
naming the kind of chart it drew: a line tile by category draws bars, and says so. A table with
no caption is named by the summary's first sentence ("Bar chart of Revenue, 2 rows").

Large reader tables page in both directions to keep at most 512 data cells mounted. The range above the table names the rows and columns on the current page. Previous page and Next page reach every value and become visible on keyboard focus. Tiles accept translated controls through `messages.chartTablePages`.

## Touch, the server and a short box

- **Touch.** The first tap on a value lights it and shows its tooltip; a second tap on the same
  value opens it, where it opens anything; a tap elsewhere moves the light. A drag along the
  plot moves the tooltip with the finger and does not scroll the page sideways; a drag up or
  down still scrolls the page. A mouse and the keyboard work as before.
- **On the server.** A chart given a width and a height renders its picture. One given only a
  height (its width is measured in the browser) renders a box of that height that holds its
  summary and the first table page. Once hydrated, a reader can navigate all pages.
- **In the browser.** The first measured size draws immediately. During a continuous resize the previous picture stays on screen until the box settles for 120 ms. The tiles bring no calendar library and no decimal library to the page.
  Core's reader of text time and its decimal text need neither (`parseTextTime`, `parseExact`,
  `formatExact`), so the tiles use core's own, and a law in core holds each to the library it
  stands in for.
- **A tooltip stays inside its chart.** It is never wider than the tile. In a tile too short
  for all of a stop's values it holds the ones there is room for, the chosen one among them,
  and counts the rest; as the pointer or the keyboard chooses another value, the ones it holds
  move with it.
- **A resize draws once a frame**, and a pointer moving inside one stop draws nothing.

## What a tile draws

Each tile kind, its query, its options and what it draws of another shape are described in
`docs/react.md` (Charts). A tile's chart is told which way the model says is better for its
measure (`better`), so a funnel's drop, a heatmap's best cell, a bar's gap from its goal, the
sides of a level and an interval clear of its line are judged by it. A tile with no value to draw says `noData`: it is never an empty box. A tile's
caption names the picture drawn, not the kind asked for: an area tile draws lines of a rate
and of separate measures, and columns of one period; a funnel tile draws columns of an answer
over time and ordered bars when a step is negative or rises. A funnel's steps are the values read in one
unit. A heatmap over more periods than its picture has room for shares columns, each cell
the average of its periods, and such a cell opens nothing. A bar tile's
`display.against` is drawn as a tick on each bar only where it is read in the bars' own unit
and a bar is left to stand on. With more periods than the plot has pixels, a line keeps the
least and the most of each pixel column, and columns share a column as tall as their average,
which the chart says in its summary and beside each period.


Over time, a line tile draws lines and a bar tile columns, in time order whatever order the
rows came in, of the values read on the first unit's axis; a value in a second unit is not
drawn on that scale and is named under the chart. A bar tile's columns stack only when its
series are the parts of one split (a measure by status) of a value that adds up, as on the
Recharts tiles. Whether it adds up is the answer's to say, for a measure and a calc, and core's
`addsUp` is the one reader of it: a value that does not add up (an average, a rate), or an
answer from an older server that does not say, is never stacked or summed. Separate
measures, such as Tasks and Hours, stand side by side, each column to its own value, since a
column of one on the other would reach a total that means nothing. By category, both draw
bars of one value per category: a bar tile ranks them, rows with no value after the rest
(an ungrained time column preserves the answer’s order, so order the query by time for chronological bars); a line tile keeps the answer's order, a row with no value in its place.
Other is last either way. A split of a measure that adds up is drawn as one bar per category,
the sum of its parts: no one row stands behind such a bar, so it opens nothing, where the
Recharts tile's stacked parts each open their own row. The note under it says what each bar
adds up ("Each bar adds up low, high and Other"), never that the parts are not drawn; only what
is really left out (a second measure) is named as not drawn. A tile with no value to draw at all
uses the widget's custom empty text or the dashboards' words (`noData`, in a `dd-tile-state`), as a tile with no rows does. A row with no time
bucket has no place on a time axis: it is not drawn, and is named under the chart by the
dashboards' word for it ("No week").

Every value is written as the answer's own cell, and a bar that sums a split as the exact sum
of its parts' cells, so an exact amount keeps every digit. Day and week labels include the year when the buckets span multiple calendar years. An hour is named in the answer's zone, where the other
tiles still show the instant as it was sent (`2026-11-09T05:00:00.000000Z`); how they name an
hour is theirs to change. The hour a clock change repeats is two buckets that would read alike,
so in the tooltip, the summary and the table each of the two also says its zone's short name
("1:00 AM PDT", "1:00 AM PST"); the axis's short labels come from the charts' own calendar and
still read alike. A rate split by category draws its first part, named by its column and then
that part ("Done · high"), as the dashboards join a split's names. A widget's own colours (`display.colors`) go by series label, as on
the Recharts tiles: bars of one series wear that series' colour, and the row that is Other
stays grey. Over time, a series that is Other is the quiet grey unless `display.colors` paints
it.

## Known gaps

- **Past six series, colours repeat.** A chart of more series than the palette has colours
  draws two of them in one colour, in one stack too, and with very many series some lines have
  no name at their end. The tooltip and the table name every series. Limit a split (a query's
  `limit` with `other`) to keep a chart inside the palette.
- **A name written right to left beside a value** can draw the value's sign or unit on the
  wrong side of its digits, in the picture's end labels.
- **Chart summaries are English.** The note under a bar that adds up a split ("Each bar adds up
  …") is translated with `messages.chartSummed`. Hosts can translate the visible note under merged columns, per-period notes and the funnel’s labels through the optional chart fields on `Messages` (see `docs/react.md`).
- **A tile's notes are English.** What a tile says under its chart when it leaves out an option
  it cannot honour, or draws bars in place of a kind its answer does not fit, is not in
  `Messages`.
- **No log scale.** A density says when most of its values sit in one band, and does not fix
  it; a scatter whose points crowd one corner says nothing of it.
- **The number's ring** takes no colour from `display.colors`.
- **A gap is said as the table writes it.** The dashboards have one word for a number with no
  value, the table's cell text (`noValue`, "–"), and no worded form ("No value"); `empty`
  ("None") names a group with no value, not a number. So a tile's tooltip and live text say
  "Nov 9. Tasks –" at a gap until `Messages` has a spoken word for it, which `Chart` would then take
  apart from the table's.
- **Two things this package repeats.** The " · " that joins a split's measure to its part
  ("Done · high" in `src/answer-rows.ts`) is the one the dashboards' `toSeries` joins a split's names
  with, written again here. The focus ring on a chart's box repeats the theme's ring for what
  opens, which does not reach a `.dd-chart`. (A cell's digits are core's `cellDigits`; the cell behind a
  point and a point's raw x are read from `@derive-to/dashboards-react`: `pointCell`,
  `toSeries(answer).xAt`.)

### Selectable headlines

```tsx
import { MetricCard } from "derive-dashboards/charts-react";
import "derive-dashboards/charts-react/chart.css";

<MetricCard label="Replay rate" value="90%" detail="9 of 10 players"
  selected={metric === "replay"} onSelect={() => setMetric("replay")} />
```

Pass the value already formatted for the reader. A missing value (`null`) displays
a dash. Leave out `selected` and `onSelect` together for a read-only card. The
selectable version uses a single native button with its pressed state exposed to
assistive technology. The parent controls the selection and the surrounding layout.
