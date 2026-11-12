# Library overhead

`pnpm --filter example-acme bench` measures what the library adds to a dashboard tile: the
time from a `Request` to `/dashboards/tile` to its `Response`, with the database's own time
taken out. The M1 gate is **p95 under 1 ms**; the script exits 1 above it, and CI runs it.

## Conditions

- **Path:** the full handler: body parsing and checks, `can`, the dashboard lookup,
  composition, the sensitive check, binding, planning, `assertPlan` before every statement,
  SQL building, decoding, shaping (ranking, fill, calc), result columns, the receipt with
  its SHA-256 query hash, and the JSON response. No cache.
- **Database time removed:** every statement runs once against Postgres (PGlite) and its
  rows are recorded; measured runs replay them from memory, so no I/O is timed.
- **Workload:** the Acme overview dashboard, 8 tiles (numbers, a limited ranking with Other
  and total, a zero-filled monthly series, a percentile, a ratio-style average) for 3 viewers
  (an admin, a team member under a row policy, another tenant): 24 tile requests in rotation.
- **Time storage:** `timestamptz` for tasks and `date` for invoices.
- **Runs:** 300 warm-up requests, then 3,000 measured, one at a time, on one Node process.

## Results

| Date | Machine | Node | p50 | p95 | p99 |
| --- | --- | --- | --- | --- | --- |
| 12 Nov 2026 | Apple silicon laptop | 22.21 | 0.14 ms | 0.37 ms | 0.57 ms |
