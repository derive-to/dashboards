---
"derive-dashboards": minor
---

Tables read better, and a viewer can sort them.

- **A new look.** The header is small, muted and set in capitals, and stays in sight while the tile scrolls. Rows are parted by a lighter rule and washed under the pointer. Other is muted, and the total is set apart by weight and a full rule above it. Words keep to one line with an ellipsis, and a cut text's whole self shows on hover; the first column of words takes the room the numbers leave. Yes and no are quiet badges, and a missing value is muted. The drill panel's records table gets the same look, with its numbers set to the right.
- **Sort by a click.** A column's header sorts its rows for that viewer: values largest first, words A to Z, then the other way, then the answer's own order. Other and the total stay under the rows, a row with no value is last either way, and amounts a float cannot tell apart are compared by their digits. Nothing is saved.
- **Bars and shading.** `display.bars` (a list of query entries) draws a bar in each cell of those columns, as long as the value is beside the column's largest; `display.heat` shades cells by their value; `display.compact` draws the rows closer together. An entry is named as the widget's query names it, or by the id its column has in an answer. A name that is no measure or calc of the query is refused when a dashboard in code is loaded or an edit sets it.
- **A table fits its tile.** It measures the room it has. Where its columns do not fit a tile under 480px wide, each row becomes a small card with each value beside its column's label. In a wider tile it keeps its columns and scrolls sideways under its first column, which stays in sight.
- **Long tables.** A table of more than 500 rows draws its first 500 with a button that draws 500 more at each press, so a long answer does not hold the page up.

New theme variables, each with a default: `--dd-line-soft`, `--dd-hover`, `--dd-table-pad-x`, `--dd-table-pad-y`.

`Messages` has two new words, `sortBy` and `showMoreRows`. A dictionary you pass as `messages` is laid over English, so nothing is needed there; an object you typed as a whole `Messages` needs both.

`sharedDisplay` gives only the two options every kind takes (`keepDateRange`, `empty`), typed `SharedDisplay`. Core exports `entryAliases(query)`: the id each entry of a stored query has in an answer.
