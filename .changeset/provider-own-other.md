---
"derive-dashboards": minor
---

A query provider now answers a group's own Other, so a builder's top ten keeps the rest as Other on every source. The library asks the provider plain queries: the field's values ranked alone, the query kept to the top ones, and the rest as one more query that filters them out. So Other is exact for medians, rates and overlapping groups, and the total reads every value. A provider that cannot filter by the field refuses with `PROVIDER_UNSUPPORTED`, and that group shows every value instead. The meta no longer says `other: false`: every source offers Other on a group. A provider's `other: false` now speaks only of the query's own Other.
