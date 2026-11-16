# Library overhead

`pnpm --filter example-acme bench` measures what the library adds to a dashboard tile: the
time from a `Request` to `/dashboards/tile` to its `Response`, with the database's own time
taken out. The M1 gate is **p95 under 1 ms** on the reference machine below; the script exits 1
at or above it.

CI runs the same bench with `--ci` as a regression guard. Its shared runners vary several
times between runs of the same build (p50 0.37 to 0.63 ms, p95 1.1 to 2.2 ms), so a tail limit
there fails at random. The guard is the median instead, which noise moves far less: p50 under
1 ms, about seven times the reference machine's 0.14 ms. The p95 gate is measured here, under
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

# Capacity on real Postgres

The overhead bench takes the database out. This one puts it back: what a viewer waits for on
a real Postgres with a million tasks, how many viewers one process serves, and what happens
when the pool is too small for the load.

```sh
DATABASE_URL=postgres://user@127.0.0.1:5432/scratch pnpm --filter example-acme bench:capacity --tasks 500000
pnpm bench:bundle   # from the repository root, after pnpm build and node scripts/assemble.mjs
```

`bench:capacity` **drops and refills** the database it is given: point it at a scratch one. Raw
results, with the machine and versions, are in [`results/`](results/).

## Conditions

- **Data:** Acme's schema (`src/seed.ts`), two orgs of 500,000 tasks each (1,000,000 in all),
  100,000 invoices, filled in SQL with a fixed seed, then `ANALYZE`. Indexes: the primary keys,
  `task (project_id, created_at)`, `task (assignee_id)`, `invoice (org_id, issued_on)`.
- **Server:** the library as a host runs it: `deriveDashboards` with `nodePostgres(pool)`, a
  `pg` pool of 10, no answer cache, the Acme overview (11 tiles) and its row policies.
- **Viewers:** an admin, a team member under a row policy, and another tenant's admin, in turn.
- **Cold:** each tile's first answer from a fresh server and pool. **Warm:** 10 more rounds.
- **Concurrency:** 1, 8 and 32 viewers loading tiles back to back for 5 s each.
- **Saturated pool:** a pool of 2 under 40 tile requests that give up after 150 ms.
- **Browser:** the Acme sample (PGlite, 3,000 tasks) in a desktop browser, from navigation to
  every tile drawn, 5 reloads.

## Results, 16 Nov 2026

Apple M4 Pro (14 cores, 48 GB), macOS 26, Node 22.21, Postgres 16.11 (shared_buffers 256 MB,
work_mem 4 MB), commit `8b13e22`.

| Tile (warm) | p50 | p95 | | Tile (warm) | p50 | p95 |
| --- | --- | --- | --- | --- | --- | --- |
| open | 56 ms | 57 ms | | byStatus | 29 ms | 29 ms |
| doneRate | 28 ms | 29 ms | | byAssignee | 49 ms | 51 ms |
| hours | 42 ms | 42 ms | | **workload** | **597 ms** | **1,353 ms** |
| avgHours | 42 ms | 43 ms | | statusShare | 29 ms | 30 ms |
| cycle | 28 ms | 28 ms | | revenue | 20 ms | 23 ms |
| created | 177 ms | 180 ms | | drill (Breakdown) | 54 ms | 62 ms |

Cold answers match warm ones within a few ms (the slowest, `workload`, 593 ms): with no answer
cache, the time is Postgres scanning a million rows, not the library warming up.

| Viewers at once | Tiles per second | p50 | p95 | Failed |
| --- | --- | --- | --- | --- |
| 1 | 9 | 32 ms | 575 ms | 0 |
| 8 | 49 | 52 ms | 768 ms | 0 |
| 32 | 60 | 277 ms | 2,821 ms | 0 |

Throughput levels off past 8 viewers: the pool of 10 is the limit, and requests queue for a
connection. A larger pool, or the result cache ([docs/endpoints.md](../../../docs/endpoints.md#the-result-cache)), is the lever.

**Saturated pool:** of 40 requests, 6 answered and 34 gave up; each that gave up answered
`499 CANCELLED` (nothing logged), its statement was cancelled in Postgres (`pg_stat_activity`
showed none still running a second later), and the next request answered normally on a pool
back to idle.

**Bundle** (minified, gzipped, React, React DOM and Recharts excluded):
`derive-dashboards/react` 65.0 kB on first load and 6.8 kB later (the drill panel, on first
drill); with `derive-dashboards/recharts`, 75.5 kB and 13.8 kB.

**Browser:** every tile drawn 225–283 ms after navigation (median 248 ms) across 5 reloads.

### What this shows to fix

- **`workload`** (the top 5 assignees by count, each split by its top 2 priorities, the rest as
  Other) is ten times the other tiles: the Other bucket re-ranks names under the case-folded
  comparison inside one statement over every row. It is the tile to make faster first.
- **`created`** (a zero-filled weekly series over 90 days) is the next: 177 ms.
