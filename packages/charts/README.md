# Derive Dashboards charts

Draw an SVG from ordinary data in Node or in a browser. Install `derive-dashboards` and import the `/charts` entry.

```js
import { barChart, measure, renderSvg, tableMeasure, THEMES } from "derive-dashboards/charts";

const rows = [{ label: "Started", value: 1200 }, { label: "Saved", value: 310 }];
const size = { width: 480, height: 180, measure: tableMeasure };
const scene = barChart(rows, { measure: measure("Sessions"), sort: "given" }, size);
// The colours of a picture that stands alone (a file, an email); left out, they are the
// theme's variables, which only a page with the theme's stylesheet fills in.
const svg = renderSvg(scene, { theme: THEMES.light });
```

For daily data, supply an ordered value for each day in the date range. A missing reading is a
`null` at that day's position. This example covers June 1 through June 3.

```js
import { lineChart, measure, renderSvg, tableMeasure, THEMES, timeBuckets } from "derive-dashboards/charts";

const visits = [28, null, 34];
const daily = {
	x: timeBuckets("2026-06-01", { grain: "day", count: visits.length }),
	series: [{ key: "visits", label: "Visits", measure: measure("Visits"), values: visits }],
};
const svg = renderSvg(lineChart(daily, {}, { width: 480, height: 180, measure: tableMeasure }), {
	theme: THEMES.light,
});
```

The scene includes the chart summary and the stops used for interaction. Pass numbers or null for missing values; decimal text as a driver sends a numeric (`"31900.50"`) is drawn as its number and written with every digit by a `measure`; every row and table type takes it (`ValueIn`). For a time series, supply chronological buckets and one value per bucket. Input of the wrong shape (a missing measure, an unknown grain or `focus` key, a size of zero), too many or too few values, out-of-order buckets, two series with one key, text that is no number, an infinity, a currency that is no ISO 4217 code and a locale that is not one raise a `ChartInputError`. So does an option key a function does not take (`measure("x", { curency: "USD" })`: field `options.curency`, "Did you mean \"currency\"?"). A line, column or area chart reads every series on its first series' axis: a series whose `measure` is in another unit (a currency, a percent) is not drawn there, and is named under the chart and in `scene.left`. From your own dated rows, as your driver returns them, `timeBuckets("2026-06-01", { grain: "day", count: 3, rows, at: "day", series: { visits: measure("Visits") } })` makes the table; its days start in `timezone` (UTC when left out), where a date with no offset is read too. A `ChartInputError`'s `field` is the path of the input to fix, as you passed it: `series[1].values[0]`, `rows[3].value`, `values[2][4]`; its `code` is always `CHART_INPUT`. A chart reads its data once a table or a list, so drawing it again at a new size redoes only the layout: give new data as a new table or list, not the same one changed. The React entry renders the same scene with keyboard navigation, tooltips and an accessible table. [Chart examples and dashboard tiles](../../docs/react.md#charts).

`courseChart(table, {}, size)` draws one series alone in a small box, with no header, axis or words: columns for a measure that adds up, a line for one that does not, the period still running lighter or dotted. It is the small trend a number tile draws beside its number.

`measure(label, { currency, percent, locale })` writes every number a chart shows (a label, a tick, a tooltip, the summary) by the same rule as the React kit ([Numbers](../../docs/react.md#numbers)): within a tenth of itself and never as zero when it is not ($0.004, −$0.004, 0.04%, ¥0.4), in its currency's own places, with a true minus (U+2212).

A chart with no room for everything names what it left out where it would have gone, as many by name as the line has room for and the rest counted ("Not shown: e, f, 3 more", the `notShown` word; a host's own should part two names by something wider than a digit and write the count in one form whatever its number, so the line grows as it names more; words that do not still get a line that fits, which may name fewer than there was room for), and lists it in the scene as `left`, by key and name. Its table (the hover's `matrix`, for small multiples) still holds every series, those left out too. Small multiples give their panels to the series that reach highest, so the largest series is never the one left out. A ranked bar always carries its number, in full where there is room, else short (the measure's `tick`), else with the row names left to the tooltip and the table; a bar chart with room for no number draws no bar, so a bar below zero never reads as one above it. A text cut to fit ("A very long category n…") keeps its whole as `full`, written as its SVG `<title>`.
