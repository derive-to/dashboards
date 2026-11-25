---
"derive-dashboards": minor
---

The charts entry draws five more kinds. Each has an options table and a list of what it does when things do not fit, in `packages/charts/README.md` and in `docs/react.md` (Parts, stacks, treemaps, flows and swarms).

- `partsChart` draws the parts of one whole as one bar cut into labelled segments, where another library would draw a pie.
- `stackChart` draws bars by category split into the same parts: stacked, as shares, or side by side. `stackOf(rows)` makes its data from long rows of row, part and value.
- `treemapChart` draws the parts of one whole as cells whose areas are their shares, for a whole of many parts.
- `flowChart` draws where a quantity goes, stage by stage, as bars joined by ribbons.
- `swarmChart` draws every point of a spread as its own dot along one axis, a row per group, sized when given a `size` measure.

What the five share:

- They take driver rows as they come: decimal text and null.
- A missing value is never drawn as zero. What is not drawn is named by why, under the plot and in the summary.
- A chart with data and no room writes "Too small to draw".
- A measure that does not add up (`measure(label, { additive: false })`, an average or a rate) is drawn side by side in a stack, and draws no part or path in a parts chart, a treemap or a flow.
- Shares are worked out exactly from the digits a reader reads. A total with any value given as decimal text is added exactly, a host's number beside it by its shortest digits.
- Twins are refused with a `ChartInputError` that names both.
- A list changed in place and drawn again is read again, never drawn as it was; a resize reads it only to see that.

A renderer of your own draws them from a tile's answer, with readers from `derive-dashboards/charts-react`:

- `answerRows` reads an answer for a parts chart or a treemap; `answerStack`, `answerFlow` and `answerSwarm` read one for the other three kinds.
- Each gives the kind's data, its measure (`measureOf(column, format)`), and `rowAt(stop, item)`: the answer's row behind a mark, for drill. `answerSwarm` also gives `keyAt(row)`, the key of the point a row of the answer is, for `focus`.
- A decimal the answer gives as text reaches the chart as its own digits, so a total past what a float holds says what its parts say.
- A category of a parts chart and a part of a stack take their palette place from the dashboard's book, so a value wears one colour on every tile.
- Each refuses alike, with a `ChartInputError` that names what is missing and what there is: a missing answer, a missing column, an answer of another shape (`answerRows` too, which gives rows for an answer of no rows), two rows for one pair of a stack or one path of a flow, and a locale that is none ("en_US"), as `measure` refuses it. `checkLocale` from `derive-dashboards/charts` is that check.
- `derive-dashboards/react` exports `splitKey` and `valueColumns`, so a chart kit of your own can ask the book for a value's place and read the values `toSeries` draws.

`HoverStop` may now carry a `band`, `boxes`, an `outline`, a radius `r`, and `applies` (the table's columns that apply to it). A pointer inside a stop's band finds that stop first. The new words are in `Words`, each optional in a table written before them.

Changes to charts you already draw have their own entry.
