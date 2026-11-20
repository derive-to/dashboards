---
"derive-dashboards": minor
---

"Comparison" now names one thing in the React kit and its guide: a group comparison, a table row's measures regrouped by other fields (`display.comparisons`, a drill view `by: "comparison"`). What a query reads with `time.compare` is the period before. `TileDrill.compare` is renamed `TileDrill.compareGroups`, so a renderer's drill no longer shares a name with an answer's period before (`answer.compare`); a renderer of your own that called `drill.compare` calls `drill.compareGroups`.

The React guide no longer says the plain chart functions accept bad input: more values than buckets, buckets out of order and numbers sent as text each raise a `ChartInputError`, as the charts README says.
