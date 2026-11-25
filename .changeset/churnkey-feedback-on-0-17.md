---
"derive-dashboards": minor
---

Nine fixes from a pass over a customer's dashboards on 0.17.0: what a drill's tabs and parts say, what a heatmap marks, and what a chart with no data draws.

- **The rows tab of a count with a condition.** A drill of "Times picked 1,431" named its rows by the source's noun: "Times it was offered 1,431", which says every offer was a pick. A count with a condition of its own (`where`) counts some of the source's rows, so its rows are named by its own label. The summary says so with `conditional`.
- **Explanation writes each part as its column does.** A rate read "0.33" there and "32.7%" in the header. Each part now carries its `column`.
- **A heatmap's columns are in their own order** where the field is a number or a time. They came in the order the answer first met their values: 25, 30, … 50, then 10, 15, 20 for discounts offered only at twelve months.
- **An empty heatmap cell is a hairline box**, not a dark one. Thirty of them stood as strong as the outline of the best cell.
- **The best cell is outlined only where the legend says what the outline is.** A narrow tile kept the outline and dropped the "Highest" key. `gridChart` takes `best: false` to leave both out.
- **In a heatmap's drill the clicked cell is the only one marked.** It is drawn round, and the best cell's outline and its key give way to it. It was a shade stronger than its neighbours, beside an outline on another cell.
- **A chart over time with nothing but zeros of a count or a sum says "No data for this range"**, as every other tile does. A query that fills empty periods (`fill: "zero"`) answered an account with no data with a line along zero on an axis from 0 to 1. A rate of zero is still drawn: its periods had rows.
- **A change too small for its places keeps its places.** In a column of +0.47, +0.40 and −0.55, a change of −0.0036 was written by its first figures and read as the largest. It is "−0.00" now, with the way it went. Any other number that small is still written by its first figures.
- **A number tile's drill holds the details alone**, growing out of the tile: the tile drawn again was one number at the top of an empty column. The tile's title is said once, as the heading, there and on a phone's sheet.
- Also: the small chart in the drill's header no longer runs out of the panel when its last period has a long name.
- The answers' contract changes with the two new fields (`dd-contract`): the server and the page are upgraded together, as for any release that changes an answer.
- Not in this change: small multiples as an option on line, area and bar, and one menu for a tile's Rows and CSV on a phone.
