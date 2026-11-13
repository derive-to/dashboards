---
"@derive-to/dashboards-core": patch
"derive-dashboards": patch
---

A model with tenant keys whose source is tied to none (one that skipped `defineModel`) is refused by the engine and the oracle (`PLAN_ASSERTION`), and the plan check restates the rule itself rather than sharing the planner's default. With tenant keys, the server refuses a viewer missing a key on every endpoint (403 `TENANT_MISSING`), stored dashboards included, and narrows every viewer's tenant to the model's keys; custom reads carry only those keys. The catalog check refuses a number dimension on a column that is not a number. A Postgres connection with no transaction runs a tile's independent statements at once, and opening a dashboard reads its row once (3 store statements). `tenantBinding` and `tenantKeys` are no longer exported.
