---
"derive-dashboards": minor
---

The `CreateDash` type is gone from `@derive-to/dashboards/core`. Nothing in the library used it, and it did not match the real `deriveDashboards` signature. Type a server through `deriveDashboards` itself, or `Dash<typeof options>`.
