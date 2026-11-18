---
"derive-dashboards": patch
---

`derive-dashboards check` names a missing fold function. A dimension with `collation: "ci"` runs `derive_dashboards_fold` in the database; without it `check` passed and every query on that source failed. Now `check` reports `FOLD_FUNCTION_MISSING` on each such dimension, with the fix: run `foldFunctionSql()` once, as a migration, or make the dimension `"binary"`.
