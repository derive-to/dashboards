---
"derive-dashboards": patch
---

`dashboards_query`: a question's `filters`, or a measure's `filter`, may be a list of conditions, which is read as all of them, and a condition whose `op` is `set` or `notSet` may leave out `values`, as it already may in a query, a command and a document. Both were refused before, with the shape to write instead.
