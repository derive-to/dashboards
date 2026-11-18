---
"derive-dashboards": patch
---

A filter test with `set` or `notSet` may leave out `values` (it reads none), in a document, a query or a request. A filter that does not fit says what is wrong and where (`all.0: values: ...`, `Needs `values`, `viewer` or `variable`.`, `Expected an object with `all`, ...`) instead of a bare "Invalid input".
