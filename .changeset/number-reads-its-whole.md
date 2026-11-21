---
"derive-dashboards": minor
---

A number over time shows the whole range, not its first bucket. A number tile whose query had a grain showed its first week as its headline, since a query by week has no total row. A query can now ask for its whole beside its buckets (`time: { grain, whole: true }`), and the widget builder asks for it on a number with a grain. The tile reads its large value, its second figure, its change and the line under it from that whole, and the large value and the line open the whole's rows. `NumberTile` takes a `course`, a small trend it lays beside the figures (under them in a narrow tile), and `headlineColumn` says which column of the rows by bucket that trend should draw. A tile's CSV writes the whole's rows after the rows by bucket, marked as the total.
