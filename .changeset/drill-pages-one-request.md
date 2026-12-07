---
"derive-dashboards": patch
---

A drill's "load more" now sends one request per cursor, and a request that a refresh or a newer page canceled can no longer add rows, report a page error or clear the loading state of a newer one.
