---
"derive-dashboards": minor
---

A query provider now answers a group's own Other, so a builder's top ten keeps the rest as Other on every source. The library asks the provider plain queries:

1. the field's values, ranked;
2. the query, kept to the top values;
3. the rest, as one more query that filters the top values out.

So Other is exact for medians, rates and overlapping groups. The totals and the whole, now and in the comparison period, read every value in a request of their own, asked once. A provider that cannot read those filters (it refuses or fails on them) gets that group's every value instead. The meta no longer says `other: false`, so every source offers Other on a group. A provider's `other: false` now speaks only of the query's own Other.
