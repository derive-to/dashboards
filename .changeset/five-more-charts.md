---
"derive-dashboards": minor
---

The charts entry draws five more kinds. Each has a picture, an options table and a list of what it does when things do not fit, in the docs' section [Parts, stacks, treemaps, flows and swarms](https://github.com/derive-to/dashboards/blob/main/docs/react.md#parts-stacks-treemaps-flows-and-swarms); the package's `llms.txt` names each kind and its options too.

- `partsChart` draws the parts of one whole as one bar cut into labelled segments, where another library would draw a pie.
- `stackChart` draws bars by category split into the same parts: stacked, as shares, or side by side. `stackOf(rows)` makes its data from long rows of row, part and value.
- `treemapChart` draws the parts of one whole as cells whose areas are their shares, for a whole of many parts.
- `flowChart` draws where a quantity goes, stage by stage, as bars joined by ribbons.
- `swarmChart` draws every point of a spread as its own dot along one axis, a row per group, sized when given a `size` measure.

What the five share:

- They take driver rows as they come: decimal text and null.
- A missing value is never drawn as zero. What is not drawn is named by why, under the plot and in the summary.
- A chart with data and no room writes "Too small to draw", whole or not at all.
- The line under the plot is never cut, and counts the rest of a reason only after a name. With no room for one name a reason, a treemap or a flow gives it a second line where the plot has room (a treemap only where that costs no part its cell), else it says one count ("5 not drawn").
- The parts chart, the stack and the flow draw no colour they cannot name on screen. A parts chart or a stack that cannot is too small to draw; a flow gives the colour up instead (its branches first, then an outcome's or Other's grey, for its own colour) and is drawn.
- What sorts by value breaks ties by key, so the same rows in any order draw the same picture.
- A measure that does not add up (`measure(label, { additive: false })`, an average or a rate) is drawn side by side in a stack, and draws no part or path in a parts chart, a treemap or a flow.
- Shares are worked out exactly from the digits a reader reads. A total with any value given as decimal text is added exactly, a host's number beside it by its shortest digits.
- Twins are refused with a `ChartInputError` that names both.
- A key their data does not take (in the data object, a row, a part, a link, a node or a point) is refused at its path, with the key it most likely meant, as an unknown option key is: `nodes[0].name: Unknown key "name". The keys here are key, label, tone.`, `node: … Did you mean "nodes"?`. The older kinds pass over such a key, as before.
- Long rows handed to `stackChart` are refused naming the shape it takes and `stackOf(rows)`; a list handed to `flowChart` names `{ links, nodes? }`.
- A palette place (`slot`, and a part's own) is a whole number from 0 to 5: text, a fraction or a place past the palette is refused, naming the range, where the older kinds go round the palette.
- A list changed in place and drawn again is read again, never drawn as it was; a resize reads it only to see that, once a draw.
- What hangs on the width (a swarm's handfuls) is kept for the last width only, so a list resized across many widths keeps one width's worth. A crowded swarm's resize starts its search for how many points a dot holds from the last width's count.
- A row of the reader's table for what has no mark (`scene.hover.unseen`) writes its value when it is first read, so a treemap of thousands too small to draw writes none of them to draw its cells.
- A swarm names its points with no value in its summary ("No value: Cedar, Birch, and 3 more") and lists each in the reader's table. The line under its axis (its key to the sizes, how many points a dot stands for) is written whole, or in shorter words ("10 per dot", the word `swarm.perDotShort`), or not at all; never cut.

A renderer of your own draws them from a tile's answer, with readers from `derive-dashboards/charts-react`:

- `answerRows` reads an answer for a parts chart or a treemap; `answerStack`, `answerFlow` and `answerSwarm` read one for the other three kinds.
- `answerRows` draws one value a category: of several, the first, or the one `value` names by its column's id (`value: "m2"`). It names the values it did not draw in `unused` (each column's `id` and `label`), so a host can say them under the chart.
- `answerFlow`'s nodes are always named (`AnswerNode`, its `label` a string), so a tone looked up by name type-checks under `strict`.
- Each gives the kind's data, its measure (`measureOf(column, format)`), and `rowAt(stop, item)`: the answer's row behind a mark, for drill. `answerSwarm` also gives `keyAt(row)`, the key of the point a row of the answer is, for `focus`.
- A decimal the answer gives as text reaches the chart as its own digits, so a total past what a float holds says what its parts say.
- A category of a parts chart and a part of a stack take their palette place from the dashboard's book, so a value wears one colour on every tile.
- Each refuses alike, with a `ChartInputError` that names what is missing and what there is: a missing answer, a missing column, an answer of another shape (`answerRows` too, which gives rows for an answer of no rows), two rows for one pair of a stack or one path of a flow, and a locale that is none ("en_US"), as `measure` refuses it. `checkLocale` from `derive-dashboards/charts` is that check.
- `derive-dashboards/react` exports `splitKey`, `splitSlot`, `valueColumns` and `isValue`, so a chart kit of your own can ask the book for a value's place and read the values `toSeries` draws.
- Two rows of an answer for one pair are refused in the chart's own words ("Expected one value for each row and part; answer.rows[0] already gives …"), by the one rule `derive-dashboards/charts` checks long rows and links with (`refuseTwins`, `byPair`, and the words `STACK_PAIRS` and `FLOW_LINKS`).
- `derive-dashboards/core` adds `alignedUnits` and `addDecimalTexts`: decimal texts lined up at one scale, and added exactly, with no decimal library. The charts, the readers and the tables add and compare decimal text through them.

`HoverStop` may now carry a `band`, `boxes`, an `outline`, a radius `r`, a `mark` (the box of the one mark of area it stands for), `applies` (the table's columns that apply to it), and `reasons` (why it has no value in a column that does not apply, as its table cell says it: a flow's start has "no source"). A `HoverItem` may say it `describes` its stop (a swarm point's group): it is read with the stop and is a column of the table, but no key or click chooses it. A pointer inside a stop's band finds that stop first. A lit mark of area (a cell, a segment, a node, a ribbon) is ringed in ink with the surface beside it, at least 4.5:1 from its unlit self in either theme. The new words are in `Words`, each optional in a table written before them.

Changes to charts you already draw have their own entry.
