---
"@derive-to/dashboards-core": minor
"derive-dashboards": minor
"@derive-to/dashboards-cli": minor
---

Tenancy and row policy are opt-in. A model may leave out `tenant` (an app of one tenant: every source is shared, and viewers carry no tenant); a source may leave out `policy` (every row, as `"all"`). Once a model has tenant keys, every source must still say how it is tied to them. `Viewer.tenant` and a principal's `tenant` are optional. `init` takes `--tenant` only for an app of many tenants. The `POLICY_MISSING` and `TENANT_KEYS_EMPTY` model issues are gone. New helpers `tenantKeys`, `tenantBinding` and `policyBinding` read a model with its defaults.
