---
"derive-dashboards": minor
---

Fixes from the 20 Nov audit.

Breaking:
- `derive-dashboards/core`: `MICROS_PER_SECOND`, `MICROS_PER_HOUR`, `MICROS_PER_DAY` and `Micros` are `bigint`.
- `derive-dashboards/core`: `bucketLabel`, `bucketLabels`, `bucketStart`, `nextBucketStart`, `shiftBucket`, `shiftInstant`, `inSpan` and `formatTextTime` take `bigint` microseconds.
- `derive-dashboards/core`: `momentMicros`, `parseTextTime`, `startOfDate` and `resolveNaive` return `bigint` microseconds.
- `derive-dashboards/core`: `resolveRange(range, now, calendar)` takes `now` as `bigint` and no `quantum`; use `requestInstant(now, quantumSeconds)`.
- `derive-dashboards/core/conformance`: `timeValue` returns `bigint` microseconds.
- `derive-dashboards/react`: `TileDrill.compare` is `TileDrill.compareGroups`.
- `derive-dashboards/core`: `CreateDash` is removed.
- `derive-dashboards/core/schema`: `positional` is removed.
- `derive-dashboards/core/schema`: `wireQueryShape` is removed; use `wireQuerySchema`.
- Unknown keys are refused at every depth, in options, documents and request bodies.
- A `viewer()` result that is neither a viewer nor `null` is refused as `VIEWER_INVALID`.

Also:
- One number writer for every kit.
- Unreadable stored values are counted as `VALUE_UNREAD`, with status `partial`.
- Typed start-up errors (`StartError`).
- One mark budget for charts, and chart kinds tree-shake.
