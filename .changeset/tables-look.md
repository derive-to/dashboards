---
"derive-dashboards": minor
---

Tables read better, and a viewer can sort them.

- **A new look.** The header is small, muted and set in capitals, and stays in sight while the tile scrolls. Rows are parted by a lighter rule and washed under the pointer. Other is muted, and the total is set apart by weight and a full rule above it. Words keep to one line with an ellipsis and their whole text on hover; the first column of words takes the room the numbers leave, so numbers stay in sight. Yes and no are quiet badges, and a missing value is muted. The drill panel's records table gets the same look, with its numbers set to the right.
- **Sort by a click.** A column's header sorts its rows for that viewer: values largest first, words A to Z, then the other way, then the answer's own order. Other and the total stay under the rows, a row with no value is last either way, and exact amounts are compared by their digits. Nothing is saved.
- **Bars and shading.** `display.bars` (a list of query entries) draws a bar in each cell of those columns, as long as the value is beside the column's largest; `display.heat` shades cells by their value; `display.compact` draws the rows closer together.
- **Narrow tiles.** In a tile too narrow for columns, each row becomes a small card with each value beside its column's label.

New theme variables, each with a default: `--dd-line-soft`, `--dd-hover`, `--dd-table-pad-x`, `--dd-table-pad-y`. For a renderer of your own: `Messages` has a new word, `sortBy`.
