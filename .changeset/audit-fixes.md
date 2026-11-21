---
"derive-dashboards": minor
---

Fixes from the 20 Nov audit.

Breaking:
- `derive-dashboards/core`: `MICROS_PER_DAY` and `Micros` are `bigint`; `bucketLabel` and `formatTextTime` take `bigint` microseconds and `parseTextTime` returns them.
- `derive-dashboards/core`: `bucketLabels`, `bucketStart`, `nextBucketStart`, `shiftBucket`, `shiftInstant`, `inSpan`, `resolveRange`, `momentMicros`, `MICROS_PER_SECOND`, `MICROS_PER_HOUR`, `comparisonQuery`, `comparisonSpan`, `isZone` and `EXACT_LIMIT` are removed; use `requestInstant(now, quantumSeconds)` for a request's instant and `bucketLabel` for a bucket's label.
- An exact quotient (an average, a ratio, a calc) rounds a tie half away from zero, as every number on screen does, not half to even.
- `derive-dashboards/core/conformance`: `timeValue` returns `bigint` microseconds.
- `derive-dashboards/react`: `TileDrill.compare` is `TileDrill.compareGroups`.
- `derive-dashboards/core`: `CreateDash` is removed.
- `derive-dashboards/core/schema`: `positional` is removed.
- `derive-dashboards/core/schema`: `wireQueryShape` is removed; use `wireQuerySchema`.
- Unknown keys are refused at every depth, in options, documents and request bodies.
- A `viewer()` result that is neither a viewer nor `null` is refused as `VIEWER_INVALID`.
- `derive-dashboards/core/engine`: the drill internals are removed (`KEY_FIELD`, `ROW_COUNT`, `breakdownQuery`, `composeDrill`, `countQuery`, `distinctQuery`, `drillMeasure`, `drillModel`, `drillOwner`, `flagCell`, `formulaParts`, `itemsShape`, `keptPath`, `lineFilter`, `lineScopes`, `lineSemantics`, `measuresOnly`, `offeredMembers`, `parentQuery`, `pathFields`, `population`, `rowSelection`, `scopeSteps`, `scopedLines`, `stepMembers`, `storedCell`, `summaryQuery`, `trendDimension`, `trendQuery` and their types).
- `derive-dashboards/core/schema`: `keySchema` is removed.
- `derive-dashboards/core`: `plainDecimalText`, `isInstant`, `INSTANTS`, `readTime`, `readExact`, `parseDate`, `parseNaiveTime`, `offsetSegments`, `resolveNaive`, `startOfDate` and `OffsetSegment` are removed; all but `plainDecimalText`, `isInstant`, `INSTANTS` and `OffsetSegment` stay on `derive-dashboards/core/conformance`, where `startOfDate` and `resolveNaive` return `bigint` microseconds.
- `derive-dashboards/react`: `formatBucket(label, grain, locale, { timeZone, withYear })` takes an options object as its fourth argument, and names an hour in the zone.
- `derive-dashboards/core/oracle`: a `data` key that names no source of the model is refused as `QUERY_INVALID`.

Also:
- One number writer for every kit.
- Unreadable stored values are counted as `VALUE_UNREAD`, with status `partial`.
- Typed start-up errors (`StartError`).
- One mark budget for charts, and chart kinds tree-shake.
- `derive-dashboards/core/schema`: `viewerSchema`.
- `derive-dashboards/charts`: `timeBuckets(start, { rows, at, series })` makes the whole `TimeTable` from your own rows.
- Documents may leave out `specVersion`, `tabs`, `controls` and `scope`; a widget on no tab is placed by its kind (a number 3x2, others 6x4).
- `derive-dashboards/charts`: a currency that is no ISO 4217 code and a locale that is not one are refused with `ChartInputError`.
- React tables name an hour bucket in the dashboard's zone, as the chart tiles do.
- `derive-dashboards/react`: `<DashboardsProvider tiles>` takes tile answers read on the server, drawn in its HTML and hydrated with no refetch; a measure over an `elapsed` reads as a duration (`durationUnits`, chart `Measure.units`, `Scene.wants`, `Words.against`).
