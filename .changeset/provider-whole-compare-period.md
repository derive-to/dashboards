---
"@derive-to/dashboards-core": patch
---

A query provider's whole now compares over the query's own comparison period, as the engine does. Before, the whole of a grained query against the previous period read another period (the same length right before) where the range starts inside a bucket or the clocks change in that period, such as day buckets in New York over November 1.
