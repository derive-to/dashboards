---
"derive-dashboards": minor
---

Fixes from the 20 Nov audit.

Breaking:
- Time functions take and return `bigint` microseconds.
- `drill.compare` is `drill.compareGroups`.
- Unknown keys are refused at every depth, in options, documents and request bodies.
- `CreateDash` is removed.

Also:
- One number writer for every kit.
- Unreadable stored values are counted as `VALUE_UNREAD`, with status `partial`.
- Typed start-up errors (`StartError`).
- One mark budget for charts, and chart kinds tree-shake.
