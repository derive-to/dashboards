---
"derive-dashboards": minor
---

A table says more than its numbers, and a heatmap shows its best cell.

A table's widget may ask for four more things in its value columns (`display`):

- `trend`: a small chart of each row's time buckets before its number, columns for a count and a line for a rate. It needs a query over time that also asks for its whole (`time.grain` and `time.whole`); the table then has one row for each group over the whole range, and none for a bucket.
- `parts`: two values, one a part of the other (accepted, of shown), as one bar: as long as the whole beside the column's largest, with the part filled inside it. The two colours are keyed in the two columns' headers.
- `dots`: each value as a dot on a scale its column shares, with a tick where the total row stands. For a rate or an average: how each row compares with all of them.
- `change`: how each value moved against the comparison period, written after it ("↑ 0.9 pts"), in the colour of better or worse where the measure says which is which. It needs `time.compare`.

The builder offers `trend` and `change` only where the query has what they need, and a table over time that ticks its first small chart asks for its whole.

A heatmap outlines the one cell that holds its best value (the highest, or the lowest of a measure that is better lower) and keys it after its legend. A heatmap of few rows draws its cells as tiles, taller and set apart; one of many rows is as it was. For a chart of your own, `Words.best` names the key in your language.

Known gaps: a table's small chart is hidden from a screen reader, and a heatmap by two fields has no totals of its rows and columns.
