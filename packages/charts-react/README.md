# @derive-to/dashboards-charts-react

React for the Derive Dashboards charts (`@derive-to/dashboards-charts`).

| Export | What it is |
| --- | --- |
| `Chart`, `ChartProps` | Draws a scene from any chart kind: it measures its box, writes the picture as one SVG string (the same markup a server renders), and adds hover, a tooltip, keyboard steps and a hidden table for screen readers. `onSelect(stop, item)` makes its values open something: a click selects the value nearest the pointer, among all of the stop's values; with the keyboard, the arrow keys across the way the stops run choose a value of the stop (up and down where the stops run across the chart, as over time; left and right where they run down it, as a dumbbell's rows of where it was and where it is) and Enter selects it, so the keyboard reaches every value a click can. `selectable(stop, item)` says which values open: a click on one that does not does nothing, and the tooltip's `hint` and the pointer cursor show only while the value under the pointer opens. What a screen reader hears is separate from what the tooltip shows: `spoken(stop, item)` names a value that opens, and `instruction` says how to move through the chart's values that open, and describes the chart only when some value opens. `caption` captions the hidden table. `noValue` fills a cell a stop has no value for, and is what the tooltip and the screen reader say at a stop with no value, which the keyboard still stops at (the pointer lights nothing there). `children` are shown under the picture, inside the chart's box (a tile's note): a measured chart draws its picture in the room they leave, and a fixed `height` is the picture's own, the box growing past it to hold them. |
| `LineTile`, `BarTile`, `CHARTS_RENDERERS` | Line and bar tiles that turn a dashboard answer into a chart, drop-in beside the Recharts ones: `<DashboardsProvider renderers={CHARTS_RENDERERS}>`. A click, or Enter on the value the keyboard chose (up and down choose a value of a stop over time; a bar by category holds one), opens the row behind that value: one series' row at that point. A value opens only where the dashboards' drill opens its row (`drill.props`), as on the Recharts tiles; a row the server sealed closed offers nothing. They say it in the dashboards' own words, as the Recharts tiles do: the tooltip shows `drillHint`, a screen reader hears a value that opens as the chart names it (its label and value, as the tooltip and the table say them), in the dashboards' word for a mark that opens (`drillMark`), and, when some value opens, the chart's `chartPoints`; a missing value reads `noValue`. What a tile does not draw is named in a note under the picture, inside the chart's box: the first few by name, the rest counted. |

Include `chart.css` once for the tooltip and the focus ring, beside the dashboards'
`theme.css`. A chart wears the theme's names where the job is the same, so a host styles a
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

The hidden table says what the picture shows: a row per stop drawn, and a column per value
(over time, per series, one with no value at any stop too, filled with `noValue`). Rows
there was no room to draw are not in it; the summary counts them ("30 rows, 3 shown"), as the
picture does. The summary names the chart around the table, so the table does not repeat it; a
tile captions it in the dashboards' own words (`messages.chartTable`), as the Recharts tiles do,
naming the kind of chart it drew: a line tile by category draws bars, and says so.

## What a tile draws

Over time, a line tile draws lines and a bar tile columns, in time order whatever order the
rows came in, of the values read on the first unit's axis; a value in a second unit is not
drawn on that scale and is named under the chart. A bar tile's columns stack only when its
series are the parts of one split (a measure by status), as on the Recharts tiles; separate
measures, such as Tasks and Hours, stand side by side, each column to its own value, since a
column of one on the other would reach a total that means nothing. By category, both draw
bars of one value per category: a bar tile ranks them, rows with no value after the rest
(unless its x column is a time grouped with no grain, which keeps its time order, as on the
Recharts bar tile); a line tile keeps the answer's order, a row with no value in its place.
Other is last either way. A split of a measure that adds up is drawn as one bar per category,
the sum of its parts: no one row stands behind such a bar, so it opens nothing, where the
Recharts tile's stacked parts each open their own row. A tile with no value to draw at all
says so in the dashboards' words (`noData`, in a `dd-tile-state`), as a tile with no rows does. A row with no time
bucket has no place on a time axis: it is not drawn, and is named under the chart by the
dashboards' word for it ("No week").

Every value is written as the answer's own cell, and a bar that sums a split as the exact sum
of its parts' cells, so an exact amount keeps every digit. A day, a week and longer are named
as the dashboards' other tiles name them. An hour is named in the answer's zone, where the other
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

- **Whether a measure adds up is guessed.** The model knows whether a measure may be summed
  (its merge rule), but an answer's column does not carry that yet. A tile guesses from the
  column's format: a percent is never summed, anything else is. So an average or a max split by
  a second field is summed into one bar, or stacked into one column, until the answer says
  whether its measure adds up. This is about the parts of one measure's split; separate
  measures are never summed or stacked (What a tile draws).
- **A part period is named in English.** The note on a bucket the data covers only part of
  ("part of the period") reaches the tooltip, the table and the live text in English on a
  translated dashboard, beside "so far" in the dashboards' own words: the dashboards' `Messages`
  has no word for it yet (`chartWords` in `src/tiles.tsx`).
- **A gap is said as the table writes it.** The dashboards have one word for a number with no
  value, the table's cell text (`noValue`, "–"), and no worded form ("No value"); `empty`
  ("None") names a group with no value, not a number. So a tile's tooltip and live text say
  "Nov 9. –" at a gap until `Messages` has a spoken word for it, which `Chart` would then take
  apart from the table's.
- **Rules this package holds for others.** Which cells have exact
  digits (`digitsOf` in `src/exact-sum.ts`) is the number tile's rule, and the cell behind a
  point (`cellOf` in `src/from-answer.ts`) is the lookup inside the dashboards' `pointText`,
  and which column is a point's x (`xCellOf` in `src/point-keys.ts`) is `toSeries`'s; all three
  are copied until `@derive-to/dashboards-react` exports them. So is the " · " that joins a
  split's measure to its part ("Done · high" in `src/plan.ts`), which the dashboards' `toSeries`
  joins a split's names with. The focus ring on a chart's
  box repeats the theme's ring for what opens, which does not reach a `.dd-chart`.
