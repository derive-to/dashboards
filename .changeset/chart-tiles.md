---
"derive-dashboards": minor
---

The package's own charts ship, as tiles and as plain functions, with four more kinds of chart.

- **`derive-dashboards/charts-react`**: `CHARTS_RENDERERS`, a chart kit to pass to `<DashboardsProvider renderers>` in place of the Recharts one, with nothing more to install. It draws `line` and `bar`, and four kinds the Recharts kit does not have: `area` (a stacked area, or each band's share of the whole), `multiples` (a small chart per series), `heatmap` (one value by two fields, or by one field over time) and `funnel` (steps in order). Each has a tooltip under the pointer and the keyboard, a table for a screen reader, drill on its values, and a second tap to open on a touch screen. Import `derive-dashboards/charts-react/chart.css` beside the theme (`chart-unlayered.css` beside `theme-unlayered.css`). `Chart` draws one yourself.
- **`derive-dashboards/charts`**: the charts with no React in them: data in, a picture out as SVG (`lineChart`, `barChart`, `columnChart`, `areaChart`, `multiplesChart`, `gridChart`, `funnelChart` and more, and `renderSvg`).
- **New display options, typed in `DISPLAY_OPTIONS`.** A bar's `against` names a query entry to read each bar against: a tick on the bar and a line in its tooltip, not a bar of its own. A name the query does not have is refused where a display is checked, as a number's `value` is. An area's `share: true` shows proportions for nonnegative splits with a positive total. Small multiples' `ownScales: true` gives each small chart its own value axis.
- **The widget builder names the new kinds** ("Area", "Small charts", "Heat grid", "Funnel"), and offers each one the provider can draw.

- **What a tile never does.** An area tile stacks only the parts of one split: separate measures are lines, and shares are read on nonnegative data with a positive total. A funnel's steps are the values read in one unit; over time it draws columns, and where a step is negative or rises, bars, so the number stays in sight. A tile with no value to draw says "No data". A chart's table for a screen reader is captioned by what was drawn.
- **Long ranges.** With more periods than pixels a line keeps the least and the most of each pixel column, columns share a column as tall as their average, and a heat grid's cells are the average of the periods they hold; each says so.
- **Browser bundle.** Importing `parseTextTime`, `parseExact` and `formatExact` from `derive-dashboards/core` leaves the calendar and decimal libraries out of the bundle. On a page already using `derive-dashboards/react`, adding the chart renderers cost 64.1 KiB gzip in the release build.

- **Histogram ranges.** A single bin keeps both endpoints in its summary and tooltip when the measure writes them differently, even for adjacent representable numbers. The axis labels both ends when they fit.

`Messages.chartTable` now takes any of the six kinds (`ChartKind`), so a translation that switched on `"line" | "bar"` should name the other four.
