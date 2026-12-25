---
"derive-dashboards": minor
---

Case-insensitive members read much faster on plain ASCII text: the fold function lowercases it instead of looking up every character. Answers are the same.

To get it, run `foldFunctionSql()` again: it replaces the function in place, and indexes on `derive_dashboards_fold(...)` stay valid. A database connection that was already open may plan without such an index until it reconnects, so recycle long-lived pools after running it. `tableOnlyFoldFunctionSql()` returns the earlier function, to go back.
