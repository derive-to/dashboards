---
"derive-dashboards": patch
---

An exact measure over a source's own `sql` passes `check` when the SQL casts the column to `numeric(p, s)`. Postgres describes a query's result without its precision and scale, so `check` refused every decimal measure on such a source; the scale is now taken on the author's word, as the source's key is. A float column is still refused.
