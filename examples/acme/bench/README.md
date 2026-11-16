# Library overhead

`pnpm --filter example-acme bench` measures what the library adds to a dashboard tile: the
time from a `Request` to `/dashboards/tile` to its `Response`, with the database's own time
taken out. The M1 gate is **p95 under 1 ms** on the reference machine below; the script exits 1
at or above it.

CI runs the same bench with `--ci` as a regression guard. Its shared runners vary several
times between runs of the same build, and between runners: on 16 Nov 2026 one build measured
p50 0.95 ms on Node 24 and 1.5 ms on Node 22, where it had read 0.37 to 0.63 ms before, with
no change in the library (the same two commits measure 0.40 to 0.49 ms on one laptop). A tail
limit there fails at random. The guard is the median, which noise moves far less: p50 under
3 ms, room for a slow runner while a real regression still shows. The p95 gate is measured here, under
the conditions below, and recorded in the table.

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
- **Runs:** 500 warm-up requests, then five rounds of 600, one at a time, on one Node process.
  p95 is the median of the rounds' p95, so one round hit by a pause elsewhere on the machine
  does not decide it.

## Results

| Date | Machine | Node | p50 | p95 | p99 |
| --- | --- | --- | --- | --- | --- |
| 12 Nov 2026 | Apple silicon laptop (reference) | 22.21 | 0.14 ms | 0.35 ms | 0.56 ms |
