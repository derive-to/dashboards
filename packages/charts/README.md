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

The scene includes the chart summary and the stops used for interaction. Pass numbers or null for missing values; decimal text as a driver sends a numeric (`"31900.50"`) is drawn as its number and written with every digit by a `measure`; every row and table type takes it (`ValueIn`). For a time series, supply chronological buckets and one value per bucket. Input of the wrong shape (a missing measure, an unknown grain or `focus` key, a size of zero), too many or too few values, out-of-order buckets, two series with one key, two parts of a whole with one key (in a parts chart, a treemap or a stack, as a row given no key is known by its label), two rows of a stack with one key, two links of a flow for one pair of nodes, two points of a swarm with one key (a point given no key is known by its label), two long rows for one row and part (`stackOf`), text that is no number, an infinity, a currency that is no ISO 4217 code and a locale that is not one raise a `ChartInputError`. So does an option key a function does not take (`measure("x", { curency: "USD" })`: field `options.curency`, "Did you mean \"currency\"?"). A line, column or area chart reads every series on its first series' axis: a series whose `measure` is in another unit (a currency, a percent) is not drawn there, and is named under the chart and in `scene.left`. From your own dated rows, as your driver returns them, `timeBuckets("2026-06-01", { grain: "day", count: 3, rows, at: "day", series: { visits: measure("Visits") } })` makes the table; its days start in `timezone` (UTC when left out), where a date with no offset is read too. A `ChartInputError`'s `field` is the path of the input to fix, as you passed it: `series[1].values[0]`, `rows[3].value`, `values[2][4]`; its `code` is always `CHART_INPUT`. A chart reads its data once a table or a list, so drawing it again at a new size redoes only the layout: give new data as a new table or list, not the same one changed. The React entry renders the same scene with keyboard navigation, tooltips and an accessible table. [Chart examples and dashboard tiles](../../docs/react.md#charts).

`courseChart(table, {}, size)` draws one series alone in a small box, with no header, axis or words: columns for a measure that adds up, a line for one that does not, the period still running lighter or dotted. It is the small trend a number tile draws beside its number.

`partsChart(rows, { measure, sort }, size)` draws the parts of one whole as a single bar cut into segments, each as long as its share, where another library would draw a pie. Each part is named over its segment with its share and value; labels that would collide slide apart and are tied to their segments by thin leaders, then go up a line, then give up their value, and only then do the smallest parts lose their label and get a row under the bar instead. Past the palette's six colours the smallest parts fold into one grey Other ("Other (4)"), and so do parts too thin to point at when two or more are; a lone part that thin keeps its segment, and a pointer finds it in a band 4 pixels wide centred on it (cut at the bar's ends). A part with no value, or one below zero, has no segment: it is named in the rows under the bar (or, with no room for its row, on the line under them, by why) and in the summary, and no total is written, since the parts drawn are not the whole. The shares are of the parts drawn: a part with no value says in its row that it is not in them, a pointer is told "Share of those with a value", or "Share of those above zero" when a part is below zero, and the summary names such parts as not in the shares. Every segment is named, over the bar or in a row under it: with no room for that, the chart writes "Too small to draw" where the bar would be. With no part above zero there is no bar, and the rows alone name each part and why. Given no rows, or a measure that does not add up (`additive: false`, as a rate or an average is: it has no whole), it draws no bar and says why where the bar would be. Like a chart of rows, it says how tall it would like to be (`scene.natural`).

```js
import { measure, partsChart, renderSvg, tableMeasure } from "derive-dashboards/charts";

const reasons = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing features", value: 590 },
	{ label: "Switched tools", value: 410 },
];
const svg = renderSvg(partsChart(reasons, { measure: measure("Cancellations") }, { width: 480, height: 140, measure: tableMeasure }));
```

`stackChart({ rows, parts, values }, { measure, arrange, sort }, size)` draws bars by category, each split into the same parts (`values[row][part]`, a value for each row and part). A query of category, part and value returns long rows instead, one a pair: `stackOf(rows)` makes the stack from them (`{ row, part, value }`, and `text` when the host writes a value its own way), its rows and parts in the order they first come, a pair no row gives missing (never zero); two rows for one row and part are refused with a `ChartInputError` that names both. Stacked, each bar as long as its row's total with the total written past its end (in full, else short, else not at all, so the height it asks for is the same whatever rows fit); as shares (`arrange: "share"`), every bar the whole width, so the split is what compares; or side by side (`"grouped"`), each part a thin bar of its own, which is how a measure that does not add up is always drawn, whatever `arrange` asks, since a sum of rates or averages means nothing: say so with `measure(label, { additive: false })` (a percent never adds up), as a stacked average would otherwise be summed. A legend names the parts in their palette colours in the order given. Past the palette's six, the smallest parts over all rows fold into a grey Other. Two rows with one key are refused, as two parts are. A missing value has no segment, and in a stack neither has a value below zero; both are named under the rows by why ("No value: Growth · Paused. Below zero: Scale · Left"), and a row's total is written only when it has every value. A row's shares are of its values above zero: in a row with one missing or below zero, a pointer is told its shares are of those with a value, or of those above zero, the summary names them as not in the shares, and as shares the line under the rows says a missing value is not in them. The legend names every colour the rows drawn wear, in as many lines as that takes: with no room for that and a row, the chart writes "Too small to draw". Given no rows, no value, or no value above zero to stack, it draws nothing and says why. Rows that do not fit are named on a line where the next would be, and it says how tall it would like to be (`scene.natural`).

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

`treemapChart(rows, { measure, slot }, size)` draws the parts of one whole as cells whose areas are their shares, laid out largest first from the top left and shaded in one hue, deepest for the largest: it is for a whole of too many parts for one bar. A cell writes its name, value and share as its room allows, then fewer of them, a long name broken over lines before it is cut; a cell too small to point at folds into one grey Other cell, which says how many it holds. Other holds only parts with no room of their own: when the smallest are too small to find even together, they are left out, the same line under the plot names them, and the summary gives their sum ("Too small to draw: …"). A value that is missing, zero or below zero has no area: the line under the plot names it by why ("No value, not in the shares: …", since the shares are of the parts with a value, then "Below zero: …", "Zero: …" and "Too small to draw: …"), and the summary in the same groups. With a part below zero, a share is "of those above zero". A host's own Other (a row with `other: true`, or named the host's word for Other, as a query with a limit returns its rest) is the grey Other cell, laid last under its own name, and holds whatever is folded ("Other +3"). With no part above zero, it names each row and why in rows, as the parts chart does; given no rows, or a measure that does not add up (it has no whole), it draws no cell and says why where the cells would be.

```js
import { measure, renderSvg, tableMeasure, treemapChart } from "derive-dashboards/charts";

const plans = [
	{ label: "Enterprise", value: 182_400 },
	{ label: "Business", value: 121_700 },
	{ label: "Team", value: 64_300 },
];
const svg = renderSvg(treemapChart(plans, { measure: measure("MRR", { currency: "USD" }) }, { width: 480, height: 280, measure: tableMeasure }));
```

Every share these kinds write (a part's, a cell's, a row's, a node's) is worked out as a reader works it out from the digits they read: a value's decimal text when it came as one, else the shortest digits that read back as its number. The values are added and divided exactly and rounded once, so $4.02 of $10.72 is 38%, as 9 of 24 is, and values whose sum is past what a number holds still share it truly. A share above zero and under a hundredth of a percent is written "<0.01%", in every chart that writes a share (a funnel's too), never as 0% and never with a power of ten; and a share under the whole is never written as the whole: to as many more places as tell it apart ("99.6%" of 9,960 beside 40), and within a hundredth of a percent of it as ">99.99%". A total of values given as decimal text (the parts chart's, a stack row's, a flow node's) is added exactly and written with every digit. The Other a chart makes of what it folds has one key, however many parts it holds, and a host's own Other keeps its own; its tooltip names the first few it holds, and `scene.left` lists every one. A summary names the first four of a long list and counts the rest ("Other holds 16 parts: Billing, Setup, Docs, Speed, and 12 more"), and a treemap with no one largest part (one part, or two largest that read alike) names its parts that way.

`flowChart({ links, nodes }, { measure, branches }, size)` draws where a quantity goes, stage by stage: each node a bar as tall as what passes through it, each link a ribbon as thick as what took it, on one scale, in a tint of the colour it came from. A node may say what it stands for (`tone: "good"`, `"bad"` or `"neutral"`), drawn green, red or grey, and that colour runs on to where it ends; `branches: true` gives each node of the second stage a palette colour of its own instead, skipping green when good and bad are drawn beside them. A stage with more nodes than its height has room for folds its smallest into Other; with no room for the ribbons between two stages the chart is its header and its words, and writes "Too small to draw" where it would be. A measure that does not add up (`additive: false`, an average or a rate) has no path to draw: what goes one way and what goes another make no whole, so nothing is summed and no share written, and the chart says so where it would be. Two links for one pair of nodes are refused with a `ChartInputError` that names both, as `stackOf` refuses two rows for one pair: a query that repeats a pair (a join that fans out) is never added up in silence. A node `nodes` does not name is drawn under its key: by design, so a host lists only the nodes it renames or gives an outcome. A link with no value, below zero, or of zero is not drawn, nor is a `nodes` entry whose key no link has (a stage a fixed list names that has no rows this period, or a misspelt key): the line under the plot names each, links by their two nodes, grouped by why ("No value: Kept to Paused. Below zero: Kept to Refund. Zero: Kept to Pause. No paths: Escalated"), and the summary and the reader's table (`scene.hover.unseen`) name each with why. A node that only such links reach is named in theirs, and a misspelt key is seen beside the node drawn under its own key. A missing value is not zero: a node a link with no value enters or leaves is at least what its other links add up to, so its label writes "≥ 1,300", its pointer "at least 1,300" (`words.atLeast`), and the summary says each such node once as at least its value (where it lists the starts and ends, and the rest in "Known only in part: Kept, at least 1,300", the first few named and the rest counted), and no share is written of it or of a whole it is part of, since that share is not known. A node's share is written only when it is at most its whole: a node with more out than in writes its value alone. A node's name is set apart from its value and share (in Unicode isolates), so a name read right to left does not reorder the numbers. Every label is set on a thin ring of the surface, so its words, the share in grey among them, read as on the surface wherever ribbons cross under it, in both themes. The ribbons themselves are light tints, under 3:1 against the surface: what a path carries is written at its nodes, and a path is found by pointer and by keyboard, its value in its tooltip and the reader's table. Values given as decimal text are written with every digit and added exactly. A pointer on a node is told its value, its share of the first stage, and its share of all that passed through the nodes it came from, named, when none of those is upstream of another (else no sum of them is a whole, and that share is not said); a pointer on a path is told its value and its share of all that passed through the node it leaves, of the same whole, so a node with one source and the path into it say one number (Paid 1,200, Paid to Renewed 900: both 75% of Paid, though only 900 left Paid); a link from a node to itself, or links in a loop, are refused with a `ChartInputError` naming the link that closes the loop.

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

`swarmChart(points, { measure, size, focus, label, colors, unit }, size)` draws every point as its own dot along one value axis, piled up where values are close, so the picture shows the shape of a spread and still lets a reader point at one thing; with a `group`, each group is a row of its own on the same axis, the highest median first. A dot's place across is exactly its value and only its height moves, by rule; a dashed line marks the median of each row of three or more points (two points have no middle worth a line), named over it. When the piles do not fit, the rows first give up the medians' names (the lines stay, and the line under the plot says what they are), and past that each dot stands for 2, 5, 10 or more points, the same in every row, and the line under the plot says so ("Each dot is 10 accounts", with `unit` naming what the points are). The points in `focus` keep their colour and a dot of their own, and each is named beside its dot where its name fits; one whose name finds no room is named in its tooltip and the summary only. When the dots must stand for several points, the focused points keep their own dots while that fits; when even that does not, they fold into handfuls like the rest, grey, and the summary still names them. The summary names every point in focus, one with no value too. `label: "ends"` also names the furthest out at each row's ends. With a `size` measure, a dot's area is in proportion to its point's `size` from zero up to the largest size, which is drawn widest, and a dot is never smaller than a pointer can find, so the smallest sizes may share that least dot; a scatter sizes its dots by the same rule. No size is capped: a cap would draw a large size as large as a much smaller one, while one very large size drawing the rest small is what the data says, and the key gives the values. The line under the axis keys the sizes: two dots drawn at round values, each value after its dot, then the size's name ("● $4K ● $14K MRR"), where they fit; else in words ("Dot area: MRR", `words.dotArea`). Its dots are no taller than that line, so their values are those whose dots fit it, and a reader holds a larger dot of the chart against them. A point with no size, or with a size below zero (which no area can show), is a hollow dot, and when one is drawn the key says so too: a ring and "no MRR" (`words.noSize`) or "MRR below zero" (`words.sizeBelow`), or in words, "Ring: no MRR" (`words.ringNoSize`, `words.ringSizeBelow`); where the line has room for the key's dots or its ring but not both, the ring keeps its words, since a sized dot reads as sized without them. The summary says them apart from what has no value: "Drawn hollow, no MRR: 2 points", and each size below zero by name with its value ("Drawn hollow, MRR below zero: Acme, −$5"), which a pointer is told too. A point with no value has no dot and is counted under the plot and in the summary; the line under the plot keeps that count longer than it keeps what the dashed lines are.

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

In the parts chart, the treemap and the stack, a missing value has no mark and is named; shares are of the parts drawn, so where a part has no value or is below zero the chart says so wherever it writes one ("Share of those with a value", "Share of those above zero") and its summary names that part as not in the shares; a total is written only of a whole with every part. In a flow, a link with no value has no ribbon and is named; a node it enters or leaves is written as at least what its other links add up to ("≥ 1,300"), and no share is written of that node or of a whole it is part of, since that share is not known. A part the parts chart or the treemap draws no mark for, and a link a flow does not draw, is a row of its reader's table after those drawn (`scene.hover.unseen`), with why, as a stack's row carries its values with no mark. Each of these five kinds names what it does not draw on the line under its plot, a group a reason, in the same words in every kind ("No value", "No value, not in the shares", "Below zero", "Zero", "Too small to draw", "No paths"), and its summary names them in the same groups. Given no rows or no value to draw, each says why where it would be: in one muted line ("No rows", "Every value is missing"), or, in the parts chart and the treemap, a row for each part with why it has no mark. Given data and no room to draw it, each writes "Too small to draw" there (`noRoom`): it is its header alone only in a picture too low or too narrow for that line, where `<Chart noPlot>` shows the host's words instead. The parts chart and the stack draw no colour they cannot name on screen: with no room to name every part they would draw, they are too small to draw at that size, and say so.

`measure(label, { currency, percent, whole, additive, better, locale })` makes what a chart's values are: money in a `currency`, fractions of one read as a `percent`, counts (`whole`: an axis steps in whole numbers), and which way is good (`better: "up"` or `"down"`). `additive` says whether the values add up to a whole, and is true unless `percent`: say `additive: false` for an average, a rate, a median or a distinct count, and a stack draws them side by side, never summed, while a parts chart, a treemap or a flow, which have no whole to cut, draw no part or path and say why. It writes every number a chart shows (a label, a tick, a tooltip, the summary) by the same rule as the React kit ([Numbers](../../docs/react.md#numbers)): within a tenth of itself and never as zero when it is not ($0.004, −$0.004, 0.04%, ¥0.4), in its currency's own places, with a true minus (U+2212).

A chart with no room for everything names what it left out where it would have gone, as many by name as the line has room for and the rest counted ("Not shown: e, f, 3 more", the `notShown` word, each name set apart in Unicode isolates so a name read right to left keeps the count after it; a host's Other with more folded into it, "Other +3", is set apart the same way; a host's own should part two names by something wider than a digit and write the count in one form whatever its number, so the line grows as it names more; words that do not still get a line that fits, which may name fewer than there was room for), and lists it in the scene as `left`, by key and name. Its table (the hover's `matrix`, for small multiples) still holds every series, those left out too. Small multiples give their panels to the series that reach highest, so the largest series is never the one left out. A ranked bar always carries its number, in full where there is room, else short (the measure's `tick`), else with the row names left to the tooltip and the table; a bar chart with room for no number draws no bar, so a bar below zero never reads as one above it. A text cut to fit ("A very long category n…") keeps its whole as `full`, written as its SVG `<title>`.

A chart's words are `env.words`, `ENGLISH` unless a host gives its own table. Parts, stacks, treemaps, flows and swarms add `other` (Other's name; a part whose name is the host's word for Other is taken as Other unless it says `other: false`), `holds` ("Other (4)"), `otherPlus` ("Other +3"), `share`, `total`, `belowZero`, the groups of the line that names what is not drawn (`noValues`, `notInShares`, `belowZeros`, `zeros`, `tooSmalls`, `noPaths`), the line a chart that draws nothing writes where it would be (`noRows`, `everyMissing`, `noneAbove`, `notWhole`, `noRoom`), the words for shares of the parts drawn (`shareOfValued`, `ofValued`, `shareOfAbove`, `ofAbove`, `unshared`), `tooSmall`, a flow's `atLeast` ("at least 1,300", a node that a link with no value enters or leaves), `unvalued` (a link with no value in its table; also what the React chart's screen reader hears for a value a stop's row lacks, "Paused no value"), `pathless` (its listed nodes no link has), a swarm's `dotArea` ("Dot area: MRR"), `noSize` ("no MRR"), `ringNoSize` ("Ring: no MRR"), `sizeBelow` ("MRR below zero") and `ringSizeBelow` ("Ring: MRR below zero"), and the groups `flow` (`link`, `ofAll`, `ofSource`), `parts` (`noValue`) and `swarm` (`median`, `dashed`, `ungrouped`, `group`, `noValue`, `unit`, `perDot`, `fewer`, `handful`); each is optional in a table written before them. The summary stays English.
