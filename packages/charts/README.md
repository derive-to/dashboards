# Derive Dashboards charts

Draw an SVG from ordinary data in Node or in a browser. Install `derive-dashboards` and import the `/charts` entry.

```js
import { barChart, measure, renderSvg, tableMeasure, THEMES } from "derive-dashboards/charts";

const rows = [{ label: "Started", value: 1200 }, { label: "Saved", value: 310 }];
const size = { width: 480, height: 180, measure: tableMeasure };
const scene = barChart(rows, { measure: measure("Sessions"), sort: "given" }, size);
// The colours of a picture that stands alone (a file, an email), drawn on the theme's surface;
// left out, they are the theme's variables, which only a page with the theme's stylesheet fills
// in, and nothing is painted behind the picture.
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

The scene includes the chart summary and the stops used for interaction. Pass numbers or null for missing values; decimal text as a driver sends a numeric (`"31900.50"`) is drawn as its number and written by a `measure` from its digits, so no digit a float would lose is lost (in the measure's places: `"31900.505"` in dollars is "$31,900.51"); every row and table type takes it (`ValueIn`). For a time series, supply chronological buckets and one value per bucket. Input of the wrong shape (a missing measure, an unknown grain or `focus` key, a size of zero), too many or too few values, out-of-order buckets, two series with one key, two parts of a whole with one key (in a parts chart, a treemap or a stack, as a row given no key is known by its label), two rows of a stack with one key, two links of a flow for one pair of nodes, two points of a swarm with one key (a point given no key is known by its label), two long rows for one row and part (`stackOf`), text that is no number, an infinity, a currency that is no ISO 4217 code and a locale that is not one raise a `ChartInputError` (`checkLocale(locale)` checks a locale alone, as `measure` does). So does an option key a function does not take (`measure("x", { curency: "USD" })`: field `options.curency`, "Did you mean \"currency\"?"), and a key the data of a parts chart, a treemap, a stack (and `stackOf`), a flow or a swarm does not take (`nodes[0].name`: "Unknown key \"name\". The keys here are key, label, tone."); the older kinds pass over such a key. Long rows handed to `stackChart` are refused naming its shape and `stackOf(rows)`, a list handed to `flowChart` naming `{ links, nodes? }`, a number where text belongs (a label, a key) naming the fix: "Convert a number with String() before drawing.", and a row's name that is null, as a query's NULL group is, naming its fix: "Give the group a name, for example with ?? "None"." A line, column or area chart reads every series on its first series' axis: a series whose `measure` is in another unit (a currency, a percent) is not drawn there, and is named under the chart and in `scene.left`. From your own dated rows, as your driver returns them, `timeBuckets("2026-06-01", { grain: "day", count: 3, rows, at: "day", series: { visits: measure("Visits") } })` makes the table; its days start in `timezone` (UTC when left out), where a date with no offset is read too. A `ChartInputError`'s `field` is the path of the input to fix, as you passed it: `series[1].values[0]`, `rows[3].value`, `values[2][4]`, an option by its name (`measure`, "Expected a measure, such as measure(\"Sessions\")."), where it is drawn under `env` (`env.width`, `env.measure`: "Expected a function that measures text, such as tableMeasure."); its `code` is always `CHART_INPUT`. A chart reads its data once a table or a list, so drawing it again at a new size redoes only the layout; it reads the data again only to see it holds what it held, once a draw and each value once, so a table or list changed in place (a value set, a row pushed) is read again, never drawn as it was. The React entry renders the same scene with keyboard navigation, tooltips and an accessible table. [Chart examples and dashboard tiles](../../docs/react.md#charts).

`courseChart(table, {}, size)` draws one series alone in a small box, with no header, axis or words: columns for a measure that adds up, a line for one that does not, the period still running lighter or dotted. It is the small trend a number tile draws beside its number.

## The kinds

Each kind is `(data, options, env)` to a scene. Its data is one of a few shapes:

| Data | Kinds |
| --- | --- |
| A `TimeTable`: buckets and a list of values a series (`timeBuckets` makes one) | `lineChart`, `areaChart`, `columnChart`, `multiplesChart`, `courseChart`, `statChart`, `calendarChart` (days, one series) |
| Rows of a label and a value | `barChart`, `partsChart`, `treemapChart`, `funnelChart` (steps), `waterfallChart` (steps) |
| Rows of a value then and now (`from`, `to`) | `dumbbellChart`, `slopeChart` |
| Rows of an estimate and its `low` and `high` | `intervalChart` |
| `{ rows, parts, values }` (`stackOf` makes one from long rows) | `stackChart` |
| `{ rows, columns, values }` | `gridChart` |
| `{ links, nodes? }` | `flowChart`, `chordChart` (a set to itself), `loomChart` (one set to another) |
| Points of a label and a value, with a `group` | `swarmChart`, `densityChart` |
| Points of `x` and `y`, with a `group`, a `size` or an `image` | `scatterChart` |
| A list of values | `histogramChart` |
| `{ value, goal }` | `progressChart` |

What the chord, the loom, the slope, the interval, the density, the calendar and the ring
draw, their options, and the newer options of the bar (`goal`, `names`, `around`), the line
(`between`, `around`), the columns (`shade`), the small multiples (`shape`), the parts chart
(`names`), the swarm (`curve`) and the scatter (`fit`, `corners`, `panels`, a point's `image`)
are in [Chords, looms, slopes, intervals, densities, calendars and rings](../../docs/react.md#chords-looms-slopes-intervals-densities-calendars-and-rings),
with what a renderer of its own meets in a scene: a `Blend` fill, a `TintFill` and the words on it, an `ImageNode`, and a hover
that reads one stop alone (`Hover.isolate`). The five below are documented here in full.

## Parts, stacks, treemaps, flows and swarms

Five kinds draw a whole and what it is made of (`partsChart`, `stackChart`, `treemapChart`), where a quantity goes (`flowChart`) and every point of a spread (`swarmChart`). Each section says what the kind is for, what it takes, its options and what it does when things do not fit; what they share is after them.

### partsChart

`partsChart(rows, options, env)` draws the parts of one whole as one bar cut into segments, each as long as its share and named over it with its share and value: what another library draws as a pie, read along one line, where lengths compare more truly than angles. For a whole of a few parts; a treemap takes many.

A row is a part: its `label` and `value` (a number, decimal text, or null), and, when it has them, a `key` (when two parts share a label), its own `text` for the value, `other` (`true` makes it Other; `false` keeps a part named Other a part of its own) and a palette `slot` (a whole number from 0 to 5) or its own `color`.

```js
import { measure, partsChart, renderSvg, tableMeasure } from "derive-dashboards/charts";

const reasons = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing features", value: 590 },
	{ label: "Switched tools", value: 410 },
];
const svg = renderSvg(partsChart(reasons, { measure: measure("Cancellations") }, { width: 480, height: 140, measure: tableMeasure }));
```

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up (`additive: false`, an average or a rate; a percent never adds up) has no whole: no bar is drawn, and the chart says why. |
| `sort` | `"given"` or `"value"` | `"given"` | The parts in the order given, or largest first, ties by key; what Other holds and the parts with no segment follow the same order. Other is last either way. |
| `names` | `"over"` or `"under"` | `"over"` | Where the parts are named: over the bar, or mirrored under it, for a bar right below a headline that names over it would crowd. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- Labels that would collide slide apart, tied to their segments by leaders (a thin grey tick where one runs straight, the part's own colour where a label had to move away), then take a second line; then each gives up its value and keeps its name and share; then the bar stands alone with a row per part under it; only then do the smallest parts lose their labels and get a row under the bar.
- Past the palette's six colours the smallest parts fold into one grey Other ("Other (4)"), and so do parts too thin to point at when two or more are. A lone part that thin keeps its segment, and a pointer finds it in a band 4 pixels wide centred on it (cut at the bar's ends).
- A part with no value, or one below zero, has no segment. Its row under the bar names it with why (with no room for its row, the line under the rows names it, by why), and so does the summary. The shares are of the parts drawn, and say so: a pointer is told "Share of those with a value" or "Share of those above zero", and the summary names such a part as not in the shares. No total is written, since the parts drawn are not the whole.
- With no part above zero there is no bar: a row for each part says why.
- Every segment is named, over the bar or in a row under it: with no room for that, it writes "Too small to draw" where the bar would be. Given no rows, or a measure that does not add up, it says why there.
- It says how tall it would like to be (`scene.natural`), as a chart of rows does.

### stackChart

`stackChart(data, options, env)` draws bars by category, each split into the same parts: sessions by plan, split by outcome. It answers how the split differs from one row to the next and, stacked, which rows are largest. A legend over the rows names the parts in their palette colours, in the order given, the same in every row. Stacked, each segment is as long as its value on one scale every row shares, the 2 px partings between segments aside, so a part reads the same in every row and a bar runs past its total by its partings; as shares, each row's partings come out of its width first, as a parts bar's do. Sorted by total (`sort: "value"`), rows that tie go by key, so the same rows in any order draw alike.

The data is `{ rows, parts, values }`: each row and part a `label` (and a `key` when two share one; a row may be `other`, a part `other`, a `slot` (a whole number from 0 to 5) or a `color`), `values[row][part]` a number, decimal text or null (a row's list may be shorter than the parts, the rest missing), and `texts[row][part]` the host's own text for a value. A query of category, part and value returns long rows instead, one a pair: `stackOf(rows)` makes the stack of them (`{ row, part, value }`, and `text` when the host writes a value its own way), its rows and parts in the order they first come, a pair no row gives missing (never zero), and two rows for one pair refused with a `ChartInputError` that names both.

```js
import { measure, renderSvg, stackChart, stackOf, tableMeasure } from "derive-dashboards/charts";

const size = { width: 560, height: 220, measure: tableMeasure };
const sessions = {
	rows: [{ label: "Starter" }, { label: "Growth" }, { label: "Scale" }],
	parts: [{ label: "Kept" }, { label: "Paused" }, { label: "Left" }],
	values: [
		[412, 138, 590],
		[655, 160, 402],
		[388, 71, 156],
	],
};
const svg = renderSvg(stackChart(sessions, { measure: measure("Sessions") }, size));

// An average does not add up: drawn side by side, never stacked and summed. From long rows, as a
// query of plan, platform and average returns them; Growth has no App row, so it is missing.
const minutes = stackOf([
	{ row: "Starter", part: "Web", value: 12.5 },
	{ row: "Starter", part: "App", value: 18 },
	{ row: "Growth", part: "Web", value: 21 },
]);
const average = measure("Avg session minutes", { additive: false });
const sideBySide = renderSvg(stackChart(minutes, { measure: average }, size));
```

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up (`additive: false`, an average or a rate; a percent never adds up) is always drawn side by side, whatever `arrange` asks: a sum of rates means nothing. |
| `arrange` | `"stacked"`, `"share"` or `"grouped"` | `"stacked"`; `"grouped"` for a measure that does not add up | Each bar as long as its row's total, the total written past its end (in full, else short, else not at all); every bar the whole width, cut by each part's share of its row; or each part a thin bar of its own, read on an axis along the foot. |
| `sort` | `"given"` or `"value"` | `"given"` | The rows in the order given, or by total, largest first. Other is last either way. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- Rows that do not fit are left out: the first that fit are drawn, and a line where the next would be names the rest ("Not shown: Plan 8, Plan 9, 13 more").
- The legend takes as many lines as it needs to name every colour the rows drawn wear. With no room for that and a row, nothing is drawn in colours it cannot name: it writes "Too small to draw".
- Past the palette's six colours, the parts smallest over all rows fold into one grey Other, last in every bar; a host's own Other folds into it too. A measure that does not add up has no sum to fold: its parts past six are not drawn, and the line under the rows names them ("Not shown: Merged, Closed"), as do the summary and `scene.left`; its tooltip and the reader's table give each row's value for them, said to be not shown.
- A missing value has no segment, and in a stack neither has a value below zero, nor anywhere a value of zero: the line under the rows names each by why ("No value: Growth · Paused. Below zero: Scale · Left. Zero: Starter · Paused"), and so does the summary; a row's total is written only when it has every value, a zero among them. A row's shares are of its values above zero: its tooltip and the summary say so, and as shares the line under the rows says a missing value is not in them.
- Given no rows, no value, or no value above zero to stack, it draws nothing and says why where the rows would be.
- It says how tall it would like to be (`scene.natural`), the same at every height.

### treemapChart

`treemapChart(rows, options, env)` draws the parts of one whole as cells whose areas are their shares, laid out largest first from the top left, near square, and shaded in one hue, deepest for the largest: for a whole of more parts than one bar can name, where a reader looks for the few that are most of it.

A row is a part, as the parts chart's: its `label` and `value`, and, when it has them, a `key`, its own `text` and `other`. The cells wear one hue, so a row takes no colour of its own.

```js
import { measure, renderSvg, tableMeasure, treemapChart } from "derive-dashboards/charts";

const plans = [
	{ label: "Enterprise", value: 182_400 },
	{ label: "Business", value: 121_700 },
	{ label: "Team", value: 64_300 },
];
const svg = renderSvg(treemapChart(plans, { measure: measure("MRR", { currency: "USD" }) }, { width: 480, height: 280, measure: tableMeasure }));
```

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up has no whole: no cell is drawn, and the chart says why. |
| `slot` | `number` | `0` | The palette place of the cells' one hue: a whole number from 0 to 5. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- A cell writes its name, value and share as its room allows, then fewer of them, a long name broken over lines before it is cut.
- A cell too small to point at folds into one grey Other cell, laid last, which says how many it holds; its tooltip names the first few, and `scene.left` every one. Other holds only parts with no room of their own: when the smallest are too small to find even together, they are left out, the line under the plot names them ("Too small to draw: …"), and the summary gives their sum. The room they would have taken is left as surface, so every cell's area is still its share of the whole.
- Parts that tie are laid by key, and the rows with no cell are named by value and key too, so the same rows in any order draw the same picture.
- A host's own Other (a row with `other: true`, or named the host's word for Other, as a query with a limit returns its rest) is that grey cell, laid last under its own name, and holds whatever is folded ("Other +3").
- A value that is missing, zero or below zero has no area: the line under the plot names it by why ("No value, not in the shares: …", since the shares are of the parts with a value, then "Below zero: …", "Zero: …"), and the summary in the same groups. With a part below zero, a share is of those above zero.
- With no part above zero it names each row and why in rows, as the parts chart does. Given no rows, or a measure that does not add up, it says why where the cells would be; with no room for them, "Too small to draw".

### flowChart

`flowChart(data, options, env)` draws where a quantity goes, stage by stage: each node an upright bar as tall as what passes through it, each path a ribbon as thick as what took it, on one scale, in a tint of the colour of the node it leaves. A node's stage is its longest path from a start, by every link given: a link that is not drawn (of zero, below zero or with no value) still places its nodes, so a node only such a link enters is no start. Beside each node are its name, its value and its share of the first stage, as many of those as fit.

The data is `{ links, nodes }`. A link is `{ from, to, value }`, by node key, as rows of a query of from, to and value arrive, one a pair; its value a number, decimal text or null. `nodes` names nodes (`{ key, label, tone }`, `label` and `tone` each optional): a node it does not name is drawn under its key, so a host lists only the nodes it renames or gives an outcome, and one listed only for its outcome keeps its key as its name. A `tone` of `"good"`, `"bad"` or `"neutral"` draws the node green, red or grey, and that colour runs on to where it ends, where some node wearing it has room for its name. Green and red differ by hue alone to many readers, so the words say it too: beside the node's name in its tooltip and the reader's table, "better outcome", "worse outcome" or "neutral outcome", and on a node that wears the colour after it, "after a worse outcome" (the `outcome` word).

```ts
import { type FlowData, flowChart, measure, renderSvg, tableMeasure } from "derive-dashboards/charts";

// `satisfies FlowData` keeps each tone the word it is, where a plain object would widen it to any string.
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
} satisfies FlowData;
const svg = renderSvg(flowChart(flow, { measure: measure("Sessions") }, { width: 560, height: 260, measure: tableMeasure }));
```

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up (`additive: false`, an average or a rate) has no path to draw: what goes one way and what goes another make no whole, so nothing is summed, no share is written, and the chart says why where it would be. |
| `slot` | `number` | `0` | The palette place of the chart's own colour: every node's, but for one a `tone` colours. A whole number from 0 to 5. |
| `branches` | `boolean` | `false` | Each node of the second stage in a palette colour of its own, top to bottom, and every node after them in the colour of the node most of it came from: a flow told apart by branch. When a node is good or bad, the branches skip the palette's green, which beside those would read as better. Where some branch's colour has no room for a name on screen, the flow is drawn by no branch. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

A pointer on a node is told its value, its share of the first stage, and its share of all that passed through the nodes it came from, named, when none of those is upstream of another (else no sum of them is a whole, and that share is not said). A pointer on a path is told its value and its share of all that passed through the node it leaves, the same whole, so a node with one source and the path into it say one number (Paid 1,200, Paid to Renewed 900: both 75% of Paid, though only 900 left Paid). A node's name is set apart from its numbers in Unicode isolates, so a name read right to left does not reorder them, and every label sits on a thin ring of the surface, so it reads wherever ribbons cross under it. The ribbons are light tints, under 3:1 against the surface: what a path carries is written at its nodes, and a path is found by pointer and by keyboard, its value in its tooltip and the reader's table.

When things do not fit:

- A stage's labels give up their shares first, then cut their names to the room their values leave (the whole name in each label's title), as the value is what a flow is read for; only where even a cut name and its value do not fit does the stage write names alone.
- A stage with more nodes than its height has room for folds its smallest into Other, which says how many it holds ("Other (2)", written whole or not at all, never cut so its count is lost); their paths become Other's, so every path is still drawn, in a ribbon it shares.
- With no room for the ribbons between two stages, it writes "Too small to draw" where it would be.
- Every colour it draws but its own is named on screen by some node that wears it, whole or cut. Where a branch's colour has no such name, the flow is drawn by no branch; where an outcome's or Other's grey has none (its nodes in a middle stage too narrow for a name), the nodes that would wear it wear the chart's own colour, and a colour that is named keeps it. It gives up a colour, never the picture.
- A link with no value, below zero, or of zero is not drawn, nor is a `nodes` entry whose key no link has (a stage a fixed list names that has no rows this period, or a misspelt key, which is then seen beside the node drawn under its own key). The line under the plot names each, links by their two nodes, grouped by why ("No value: Kept to Paused. Below zero: Kept to Refund. Zero: Kept to Pause. No paths: Escalated"), and so do the summary and the reader's table (`scene.hover.unseen`).
- A missing value is not zero: a node a link with no value enters or leaves is at least what its other links add up to. Its label writes "≥ 1,300", its pointer "at least 1,300", and the summary says each such node once as at least its value; no share is written of it, or of a whole it is part of, since that share is not known. A node a link enters with more out than in holds more than came to it, and writes its value alone.
- Two links for one pair of nodes are refused with a `ChartInputError` that names both, as `stackOf` refuses two rows for one pair: a query that repeats a pair (a join that fans out) is never added up in silence. A link from a node to itself, and links in a loop, are refused naming the link that closes it.

### swarmChart

`swarmChart(points, options, env)` draws every point as its own dot along one value axis, piled up where values are close: the shape of a spread, with every point still there to point at. With a `group`, each group is a row of its own on the same axis, the highest median first. A dot's place across is exactly its value; only its height moves, by rule, never by a simulation. The axis runs from the lowest value to the highest (from zero when the values sit near it), never further, its round numbers marked inside it, so the dots fill the plot at every width. A dashed line marks the median of each row of three or more points, named over it. The summary writes the median, the lowest and the highest (by name; where points tie at an end, its value and those points, "Highest: 94 (Amber, Birch)"; neither when every point reads alike) with every digit when the points came as decimal text, and orders points a float cannot tell apart by those digits, so it names the true median and ends whatever the points are called.

A point is its `label` and `value` (a number, decimal text, or null), and, when it has them, a `key` (its label when it has none), a `group` (the row it lies in) and a `size`.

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

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. |
| `size` | `Measure` | none | What each point's `size` is in. A dot's area is then in proportion to its size from zero up to the largest, which is drawn widest; no dot is smaller than a pointer can find, so the smallest sizes may share that least dot; no size is capped. A scatter sizes its dots by the same rule. Points given a `size` with no `size` measure are refused with a `ChartInputError` that names this option. |
| `focus` | `string[]` | none | The points kept in colour on a dot of their own, by key; the rest are grey. Each is named beside its dot where its name fits, else in its tooltip and the summary, which names every one. A key no point has is refused. |
| `label` | `"focus"` or `"ends"` | `"focus"` | Which dots are named: those in focus, or also the few furthest out at each row's ends. |
| `colors` | `"one"` or `"group"` | `"one"` | One colour for every dot, or a palette colour for each group's row, top to bottom (the row of points with no group, and rows past the palette's six, grey). |
| `slot` | `number` | `0` | The palette place of the chart's own colour: a whole number from 0 to 5. |
| `unit` | `string` | `"points"` (`words.swarm.unit`) | What the points are, counted many, in the host's language: "accounts" in "Each dot is 5 accounts". |
| `curve` | `boolean` | `false` | Each row's spread as a curve over its dots, on the bands every row shares (the density chart's), each scaled to its own tallest band. A row of fewer than 30 values gets none, and the summary names it. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- When the piles do not fit, the rows first give up the medians' names: the lines stay, and the line under the plot says what they are ("Dashed lines: median"). Where that line has no room to say it, no dashed line is drawn, and the summary names each row's median.
- Past that, each dot stands for up to 2, 5, 10 or more points, the same count in every row, and the line under the plot says so ("Each dot is 10 accounts"; where that does not fit whole, "10 per dot"; with no room for either, nothing, never cut: the summary and each handful's tooltip still say it). A row's points are taken in value order, never further apart than a dot is wide, and each dot is drawn at the middle of their values, so it holds every one of them, the lowest and the highest too: a point out on its own is never folded in with points far from it. A dot that holds fewer is a ring, drawn inside a full dot's edge, so it never looks larger than one. The points in focus keep their own dots while that fits; when even that does not, they fold into grey handfuls like the rest, and the summary still names them.
- Sizes are drawn while every point has a dot of its own and the sizes have room to be told apart; else every dot is one size, and there is no key.
- The line under the axis keys the sizes: two dots at the true areas of a small round value and the round value at or just under the largest size, each value after its dot, then the size's name ("● $200 ● $6K MRR"), the line as tall as its larger dot needs where the rows keep their room with it; else, and where the dots do not fit across, in words ("Dot area: MRR"). A point with no size, or a size below zero (which no area can show), is a hollow dot, and the key then draws a ring and says "no MRR" or "MRR below zero" (in words, "Ring: no MRR"); with room for the key's dots or its ring but not both, the ring keeps its words. The key's words are written whole or not at all, never cut: it falls back to its shorter words, and with no room for the ring and its words it writes nothing, the summary saying what is hollow. The summary says what is drawn hollow apart from what has no value ("Drawn hollow, no MRR: 2 points"; a size below zero by name with its value, which a pointer is told too).
- A point with no value has no dot. It is counted under the plot, named in the summary in the order of the points' keys ("No value: Cedar, Birch, and 3 more"), and is a row of the reader's table after the dots, its value "no value" (`scene.hover.unseen`). The line under the plot keeps that count longer than it keeps what the dashed lines are, and gives it up before a key to the sizes.
- Rows that do not fit are left out and named under the axis. With no room for a row, it writes "Too small to draw".
- Two points with one key are refused with a `ChartInputError` naming both.

### What the five share

- **Values.** A number, decimal text as a driver sends a numeric (`"1240.50"`), or null. A missing value is never zero: it has no mark, and the chart names it.
- **Shares.** Every share (a part's, a cell's, a row's, a node's) is worked out from the digits a reader reads: a value's decimal text when it came as one, else the shortest digits that read back as its number. They are added and divided exactly and rounded once, so $4.02 of $10.72 is 38%, as 9 of 24 is. A share above zero and under a hundredth of a percent is written "<0.01%", never 0% and never with a power of ten; one under the whole is never written as the whole, however small the rest: "99.6%" (9,960 of 10,000), and ">99.99%" within a hundredth of a percent of it (1 beside 1e-21 too); a part is written "100%" only when no other part is above zero. A funnel writes its shares by the same rule.
- **Totals.** A total with any value given as decimal text (the parts chart's, a stack row's, a flow node's) is added exactly, each value given as a number by the shortest digits that read back as it, so no digit a float would lose is lost, a host's number beside a driver's text too; it is written in the measure's places, as any value is: in dollars, "4.02", "6.70" and "0.000001" add up to "$10.72", and "12345678901234567.89" and the number 0.12 to "$12,345,678,901,234,568.01". A total of numbers alone is a number.
- **Shares of what.** Shares are of the parts drawn. Where a part has no value or is below zero the chart says what they are of, wherever it writes one ("Share of those with a value", "Share of those above zero", "75% of those above zero"), a stack's summary too ("Largest part: Kept, 64% of those above zero"), and its summary names that part as not in the shares.
- **What is not drawn.** The line under the plot names it, a group a reason, in the same words in every kind ("No value", "No value, not in the shares", "Below zero", "Zero", "Too small to draw", "No paths", and a stack's "Not shown"), and the summary names it in the same groups. The line is never cut: every group names one at least, and a count of the rest only follows a name. Where one name a group does not fit, a treemap and a flow give it a second line when the plot has room for it (a treemap only when the second line costs no part its cell); else it says one count that fits ("5 not drawn", the `notDrawn` word), every name still in the summary and the reader's table. A part the parts chart or the treemap draws no mark for, a link a flow does not draw, and a point a swarm has no value for, is a row of the reader's table after those drawn (`scene.hover.unseen`), with why; its value is written when the row is first read, so a treemap of thousands too small to draw writes none of them to draw its cells.
- **Nothing to draw.** Given no rows or no value, each says why where it would be, in one muted line ("No rows", "Every value is missing"), or, in the parts chart and the treemap, a row for each part with why. Given data and no room, it writes "Too small to draw" (`words.noRoom`). The line is written whole or not at all: it is its header alone in a picture too low or too narrow for the whole line, where `<Chart noPlot>` shows the host's words. The parts chart, the stack and the flow draw no colour they cannot name on screen.
- **Other.** The Other a chart makes of what it folds has one key, however many parts it holds, so a picture of thousands of parts stays small; a host's own Other keeps its own. Its tooltip names the first few it holds, and `scene.left` lists every one.
- **Summaries.** A summary names the first four of a long list and counts the rest ("Other holds 16 parts: Billing, Setup, Docs, Speed, and 12 more"), in one form in every kind, a swarm's points with no value too; the swarm names every point in focus, since the host chose each. A treemap with no one largest part (one part, or two largest that read alike) names its parts that way.
- **Twins.** Two of what must be one are refused with a `ChartInputError` that names both: two parts of one whole with one key (a parts chart, a treemap, a stack), two rows of a stack with one key, two links of a flow for one pair of nodes, and two points of a swarm with one key (a part, a row or a point given no key is known by its label). The older kinds (bars, a funnel, a waterfall, a grid) draw twin rows as they always have.
- **Resizing.** Each reads its data once a list: drawn again at a new size, it redoes only its layout and what it says of the size (how many rows are shown). It reads the list again only to see it holds what it held, once a draw, each value once and nothing made; a list changed in place (a value set, a row pushed, as a store that updates its rows does) is read again, never drawn as it was. What hangs on the width (a swarm's handfuls) is kept for the last width only, so a list resized across many widths keeps one width's worth; a swarm too crowded for a dot a point starts its search for how many points a dot holds from the count the last width took, and steps down to see that the one under it still does not fit, which finds the same count as a search from the smallest.

## Measures, what is left out, and words

`measure(label, { currency, percent, whole, additive, better, locale })` makes what a chart's values are: money in a `currency`, fractions of one read as a `percent`, counts (`whole`: an axis steps in whole numbers), and which way is good (`better: "up"` or `"down"`). `additive` says whether the values add up to a whole, and is true unless `percent`: say `additive: false` for an average, a rate, a median or a distinct count, and a stack draws them side by side, never summed, while a parts chart, a treemap or a flow, which have no whole to cut, draw no part or path and say why. It writes every number a chart shows (a label, a tick, a tooltip, the summary) by the same rule as the React kit ([Numbers](../../docs/react.md#numbers)): within a tenth of itself and never as zero when it is not ($0.004, −$0.004, 0.04%, ¥0.4), in its currency's own places, with a true minus (U+2212).

A chart with no room for everything names what it left out where it would have gone, as many by name as the line has room for and the rest counted ("Not shown: e, f, 3 more", the `notShown` word; with no room for one name, one count, "14 not drawn", the `notDrawn` word, and only in a width too narrow even for that the first name cut; each name set apart in Unicode isolates so a name read right to left keeps the count after it; a host's Other with more folded into it, "Other +3", is set apart the same way; a host's own should part two names by something wider than a digit and write the count in one form whatever its number, so the line grows as it names more; words that do not still get a line that fits, which may name fewer than there was room for), and lists it in the scene as `left`, by key and name. Its table (the hover's `matrix`, for small multiples) still holds every series, those left out too. Small multiples give their panels to the series that reach highest, so the largest series is never the one left out. A ranked bar always carries its number, in full where there is room, else short (the measure's `tick`), else with the row names left to the tooltip and the table; a bar chart with room for no number draws no bar, so a bar below zero never reads as one above it. A text cut to fit ("A very long category n…") keeps its whole as `full`, written as its SVG `<title>`.

A chart's words are `env.words`, `ENGLISH` unless a host gives its own table. Parts, stacks, treemaps, flows and swarms add `other` (Other's name; a part whose name is the host's word for Other is taken as Other unless it says `other: false`), `holds` ("Other (4)"), `otherPlus` ("Other +3"), `share`, `total`, `belowZero`, the groups of the line that names what is not drawn (`noValues`, `notInShares`, `belowZeros`, `zeros`, `tooSmalls`, `noPaths`) and its one count when no name a group fits (`notDrawn`), the line a chart that draws nothing writes where it would be (`noRows`, `everyMissing`, `noneAbove`, `notWhole`, `noRoom`), the words for shares of the parts drawn (`shareOfValued`, `ofValued`, `shareOfAbove`, `ofAbove`, `unshared`), `tooSmall`, `unshown` ("not shown", beside the value of a part a stack of a rate leaves out past the palette), a flow's `atLeast` ("at least 1,300", a node that a link with no value enters or leaves), `outcome` ("worse outcome", "after a worse outcome", beside a node in an outcome's colour), `unvalued` (a link, or a swarm's point, with no value in its table, and a part with no value in a parts bar's rows when no share is written; also what the React chart's screen reader hears for a value a stop's row lacks, "Paused no value"), `pathless` (its listed nodes no link has), `noSource` ("no source") and `notKnown` ("not known"), what a flow's table says where a node has no path into it to have a share of its source, and where a share is not known, a swarm's `dotArea` ("Dot area: MRR"), `noSize` ("no MRR"), `ringNoSize` ("Ring: no MRR"), `sizeBelow` ("MRR below zero") and `ringSizeBelow` ("Ring: MRR below zero"), and the groups `flow` (`link`, `ofAll`, `ofSource`) and `swarm` (`median`, `dashed`, `ungrouped`, `group`, `noValue`, `unit`, `perDot`, `perDotShort`, `fewer`, `handful`); each is optional in a table written before them. The summary stays English.

## Known gaps

- **No log scale.** A density chart says when most of its values sit in one band
  (`words.density.crowded`) and does not change the scale; a scatter whose points crowd one
  corner says nothing of it.
- **The swarm's `curve` has no tile.** No dashboard tile draws a swarm, so its curve is for a
  host that draws the swarm itself. No tile draws a stat, a treemap, a stack, a flow, a dumbbell,
  a histogram or a waterfall yet either.
- **Summaries are English.** A chart's words come from `env.words`, but the summary a screen
  reader is given is written in English.
- **Above and below the plot a pointer finds a period by its own time.** Where several periods
  share a column, a pointer in the plot finds a period drawn in the column under it. Over the
  axis labels or the header it is in no column's band and finds the period whose own middle is
  nearest, which near the end of a shared column can be one drawn in the column beside it.

### Minute history

For a time query, use `time.grain: "minute"` on a timestamp. A relative range of
`{last: 30, unit: "minute", includeCurrent: true}` includes the minute in progress.
Each minute has a distinct instant, even when the local clock repeats an hour.
For your own rows, start `timeBuckets` on a whole minute and supply the display zone.

```ts
import { columnChart, measure, timeBuckets } from "derive-dashboards/charts";

const history = timeBuckets("2026-12-22T19:50:00Z", {
  grain: "minute", count: 3, timezone: "America/New_York", running: true,
  rows: [
    { at: "2026-12-22T19:50:00Z", starts: 150 },
    { at: "2026-12-22T19:51:00Z", starts: 166 },
    { at: "2026-12-22T19:52:00Z", starts: 37 },
  ],
  at: "at", series: { starts: measure("Starts") },
});

const draw = (env: import("derive-dashboards/charts").Env) =>
  columnChart(history, {
    partial: "striped", partialColor: "--dd-series-2", valueLabels: "auto",
  }, env);
```

Incomplete buckets keep their original faint outline unless you opt in. A replacement
colour alone gives them a solid fill. Use stripes alone with several series so each
series keeps its own colour. Labels use the formatted values for one series. They
drop away together in dense or combined columns, on shaded or annotated charts,
or when there is no room. Missing measurements get no label. Saved bar widgets
use `display: {striped: true, valueLabels: true}` with the built-in charts renderer.
