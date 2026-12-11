---
"derive-dashboards": minor
---

A widget's query may be written as the question it asks. In `widget.add`, `widget.setQuery`, a document and a data page's widget, a query may leave out its `kind`, any entry's `id` (it is then its position's: `m1`, `d2`, `c1`), an order entry's `id` and a filter node's (each the first free one of its own: `o1`, `f1`), and may give `filters`, or a measure's `filter`, as a list of conditions. Each is filled in as the query is read, so what is stored has them all, and a query written in full is stored exactly as before. An agent can save the question `dashboards_query` answered as it asked it. `writtenQuery` in `derive-dashboards/core` is that reading, and the page script reads a page's widget with it.
