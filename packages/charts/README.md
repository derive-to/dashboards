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

`partsChart(rows, { measure, sort }, size)` draws the parts of one whole as a single bar cut into segments, each as long as its share, where another library would draw a pie. Each part is named over its segment with its share and value; labels that would collide slide apart and are tied to their segments by thin leaders, then go up a line, then give up their value, and only then do the smallest parts lose their label and get a row under the bar instead. Past the palette's six colours, or too thin to point at, the smallest parts fold into one grey Other ("Other (4)"). A part with no value, or one below zero, has no segment: it is named in the rows under the bar and in the summary, and no total is written, since the parts drawn are not the whole. With no part above zero there is no bar, and the rows alone name each part and why. Like a chart of rows, it says how tall it would like to be (`scene.natural`).

```js
import { measure, partsChart, renderSvg, tableMeasure } from "derive-dashboards/charts";

const reasons = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing features", value: 590 },
	{ label: "Switched tools", value: 410 },
];
const svg = renderSvg(partsChart(reasons, { measure: measure("Cancellations") }, { width: 480, height: 140, measure: tableMeasure }));
```

`stackChart({ rows, parts, values }, { measure, arrange, sort }, size)` draws bars by category, each split into the same parts (`values[row][part]`, the shape a query of category, part and value gives): stacked, each bar as long as its row's total with the total written past its end (in full, else short, else not at all, so the height it asks for is the same whatever rows fit); as shares (`arrange: "share"`), every bar the whole width, so the split is what compares; or side by side (`"grouped"`), each part a thin bar of its own, which is how a rate or an average is always drawn, since a sum of rates means nothing. A legend names the parts in their palette colours in the order given. Past the palette's six, the smallest parts over all rows fold into a grey Other. A missing value has no segment, and in a stack neither has a value below zero; both are named under the rows, and a row's total is written only when it has every value. Rows that do not fit are named on a line where the next would be, and it says how tall it would like to be (`scene.natural`).

```js
import { measure, renderSvg, stackChart, tableMeasure } from "derive-dashboards/charts";

const sessions = {
	rows: [{ label: "Starter" }, { label: "Growth" }, { label: "Scale" }],
	parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
	values: [
		[412, 138, 590],
		[655, 160, 402],
		[388, 71, 156],
	],
};
const svg = renderSvg(stackChart(sessions, { measure: measure("Sessions") }, { width: 560, height: 220, measure: tableMeasure }));
```

`treemapChart(rows, { measure, slot }, size)` draws the parts of one whole as cells whose areas are their shares, laid out largest first from the top left and shaded in one hue, deepest for the largest: it is for a whole of too many parts for one bar. A cell writes its name, value and share as its room allows, then fewer of them, a long name broken over lines before it is cut; a cell too small to point at folds into one grey Other cell, which says how many it holds. Other holds only parts with no room of their own: when the smallest are too small to find even together, they are left out, the same line under the plot names them, and the summary gives their sum ("Too small to draw: …"). A value that is missing, zero or below zero has no area: a line under the plot names it ("Not drawn: …") and the summary says why.

```js
import { measure, renderSvg, tableMeasure, treemapChart } from "derive-dashboards/charts";

const plans = [
	{ label: "Enterprise", value: 182_400 },
	{ label: "Business", value: 121_700 },
	{ label: "Team", value: 64_300 },
];
const svg = renderSvg(treemapChart(plans, { measure: measure("MRR", { currency: "USD" }) }, { width: 480, height: 280, measure: tableMeasure }));
```

`flowChart({ links, nodes }, { measure, branches }, size)` draws where a quantity goes, stage by stage: each node a bar as tall as what passes through it, each link a ribbon as thick as what took it, on one scale, in a tint of the colour it came from. A node may say what it stands for (`tone: "good"`, `"bad"` or `"neutral"`), drawn green, red or grey, and that colour runs on to where it ends; `branches: true` gives each node of the second stage a palette colour of its own instead, skipping green when good and bad are drawn beside them. A stage with more nodes than its height has room for folds its smallest into Other; with no room for the ribbons between two stages the chart is its header and its words. A node `nodes` does not name is drawn under its key: by design, so a host lists only the nodes it renames or gives an outcome (a misspelt key shows as a node of its own). A link with no value, below zero, or of zero is not drawn, and each is counted in the summary by itself, by why; values given as decimal text are written with every digit and added exactly. A pointer on a node is told its value, its share of the first stage, and its share of all that passed through the nodes it came from, named, when none of those is upstream of another (else no sum of them is a whole, and that share is not said); a link from a node to itself, or links in a loop, are refused with a `ChartInputError` naming the link that closes the loop.

```js
import { flowChart, measure, renderSvg, tableMeasure } from "derive-dashboards/charts";

const flow = {
	links: [
		{ from: "started", to: "kept", value: 1300 },
		{ from: "started", to: "left", value: 2700 },
		{ from: "kept", to: "discount", value: 700 },
	],
	nodes: [
		{ key: "started", label: "Started cancel" },
		{ key: "kept", label: "Kept", tone: "good" },
		{ key: "left", label: "Left", tone: "bad" },
		{ key: "discount", label: "Took a discount" },
	],
};
const svg = renderSvg(flowChart(flow, { measure: measure("Sessions") }, { width: 560, height: 260, measure: tableMeasure }));
```

`swarmChart(points, { measure, size, focus, label, colors, unit }, size)` draws every point as its own dot along one value axis, piled up where values are close, so the picture shows the shape of a spread and still lets a reader point at one thing; with a `group`, each group is a row of its own on the same axis, the highest median first. A dot's place across is exactly its value and only its height moves, by rule; a dashed line marks the median of each row of three or more points (two points have no middle worth a line), named over it. When the piles do not fit, the rows first give up the medians' names (the lines stay, and the line under the plot says what they are), and past that each dot stands for 2, 5, 10 or more points, the same in every row, and the line under the plot says so ("Each dot is 10 accounts", with `unit` naming what the points are). The points in `focus` keep their colour and a dot of their own, and each is named beside its dot where its name fits; one whose name finds no room is named in its tooltip and the summary only. When the dots must stand for several points, the focused points keep their own dots while that fits; when even that does not, they fold into handfuls like the rest, grey, and the summary still names them. The summary names every point in focus, one with no value too. `label: "ends"` also names the furthest out at each row's ends. With a `size` measure, a dot's area is in proportion to its point's `size` between a least and a most size (the most at the 95th percentile of the sizes, so one huge value does not shrink the rest), and a dot is never smaller than a pointer can find; a scatter sizes its dots by the same rule. A point with no value has no dot and is counted under the plot and in the summary.

```js
import { measure, renderSvg, swarmChart, tableMeasure } from "derive-dashboards/charts";

const accounts = [
	{ key: "a", label: "Amber Labs", value: 92, group: "Pro" },
	{ key: "b", label: "Birch Works", value: 71, group: "Pro" },
	{ key: "d", label: "Delta Studio", value: 18, group: "Starter" },
	{ key: "e", label: "Ember Health", value: 55, group: "Starter" },
];
const svg = renderSvg(swarmChart(accounts, { measure: measure("Health score"), focus: ["d"], unit: "accounts" }, { width: 560, height: 220, measure: tableMeasure }));
```

`measure(label, { currency, percent, locale })` writes every number a chart shows (a label, a tick, a tooltip, the summary) by the same rule as the React kit ([Numbers](../../docs/react.md#numbers)): within a tenth of itself and never as zero when it is not ($0.004, −$0.004, 0.04%, ¥0.4), in its currency's own places, with a true minus (U+2212).

A chart with no room for everything names what it left out where it would have gone, as many by name as the line has room for and the rest counted ("Not shown: e, f, 3 more", the `notShown` word; a host's own should part two names by something wider than a digit and write the count in one form whatever its number, so the line grows as it names more; words that do not still get a line that fits, which may name fewer than there was room for), and lists it in the scene as `left`, by key and name. Its table (the hover's `matrix`, for small multiples) still holds every series, those left out too. Small multiples give their panels to the series that reach highest, so the largest series is never the one left out. A ranked bar always carries its number, in full where there is room, else short (the measure's `tick`), else with the row names left to the tooltip and the table; a bar chart with room for no number draws no bar, so a bar below zero never reads as one above it. A text cut to fit ("A very long category n…") keeps its whole as `full`, written as its SVG `<title>`.

A chart's words are `env.words`, `ENGLISH` unless a host gives its own table. Parts, stacks, treemaps, flows and swarms add `other` (Other's name; a part whose name is the host's word for Other is taken as Other unless it says `other: false`), `holds` ("Other (4)"), `otherPlus` ("Other +3"), `share`, `total`, `belowZero`, `notDrawn`, and the groups `flow` (`link`, `ofAll`, `ofSource`), `parts` (`noValue`) and `swarm` (`median`, `dashed`, `ungrouped`, `group`, `noValue`, `unit`, `perDot`, `fewer`, `handful`); each is optional in a table written before them. The summary stays English.
