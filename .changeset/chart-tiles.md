---
"derive-dashboards": minor
---

The package's own charts ship, as tiles and as plain functions, with four more kinds of chart.

- **`derive-dashboards/charts-react`**: `CHARTS_RENDERERS`, a chart kit to pass to `<DashboardsProvider renderers>` in place of the Recharts one, with nothing more to install. It draws `line` and `bar`, and four kinds the Recharts kit does not have: `area` (a stacked area, or each band's share of the whole), `multiples` (a small chart per series), `heatmap` (one value by two fields, or by one field over time) and `funnel` (steps in order). Each has a tooltip under the pointer and the keyboard, a table for a screen reader, drill on its values, and a second tap to open on a touch screen. Import `derive-dashboards/charts-react/chart.css` beside the theme (`chart-unlayered.css` beside `theme-unlayered.css`). `Chart` draws one yourself.
- **`derive-dashboards/charts`**: the charts with no React in them: data in, a picture out as SVG (`lineChart`, `barChart`, `columnChart`, `areaChart`, `multiplesChart`, `gridChart`, `funnelChart` and more, and `renderSvg`).
- **New display options, typed in `DISPLAY_OPTIONS`.** A bar's `against` names a query entry to read each bar against: a tick on the bar and a line in its tooltip, not a bar of its own. A name the query does not have is refused where a display is checked, as a number's `value` is. An area's `share: true` fills the plot. Small multiples' `ownScales: true` gives each small chart its own value axis.
- **The widget builder names the new kinds** ("Area", "Small charts", "Heat grid", "Funnel"), and offers each one the provider can draw.

`Messages.chartTable` now takes any of the six kinds (`ChartKind`), so a translation that switched on `"line" | "bar"` should name the other four.
