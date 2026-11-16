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

Commit `03c40cb`, clean tree (the JSON's `source` says so), on Apple M4 Pro (14 cores, 48 GB),
macOS 26, Node 22.21, Postgres 16.11 (shared_buffers 256 MB, work_mem 4 MB). Raw:
[`results/capacity-2026-11-16-03c40cb.json`](results/capacity-2026-11-16-03c40cb.json), which also
names what each sample is made of.

**Tiles, warm** (30 rounds; admin, row-policy member and the other tenant in turn; every
timing is of a 200 answer, anything else stops the bench). Budget: p95 at most 250 ms per tile.

| Tile | p50 | p95 | Budget | | Tile | p50 | p95 | Budget |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| open | 54 ms | 58 ms | pass | | byStatus | 29 ms | 30 ms | pass |
| doneRate | 27 ms | 29 ms | pass | | byAssignee | 49 ms | 51 ms | pass |
| hours | 41 ms | 43 ms | pass | | **workload** | **594 ms** | **1,338 ms** | **fail** |
| avgHours | 42 ms | 43 ms | pass | | statusShare | 29 ms | 31 ms | pass |
| cycle | 27 ms | 29 ms | pass | | revenue | 19 ms | 19 ms | pass |
| created | 115 ms | 182 ms | pass | | drill (Breakdown, 30) | 51 ms | 53 ms | pass (150 ms) |

**First request** per tile on a new server and pool (after the fill and `ANALYZE`, so Postgres's
buffers are warm; this is the library's first use, not a cold database) is within a few ms of
warm for every tile but `open` (86 ms against 54 ms).

| Viewers at once | Elapsed | Tiles per second | p50 | p95 | Failed |
| --- | --- | --- | --- | --- | --- |
| 1 | 6.1 s | 9 | 33 ms | 597 ms | 0 |
| 8 | 5.1 s | 50 | 48 ms | 763 ms | 0 |
| 32 | 7.2 s | 42 | 272 ms | 2,997 ms | 0 |

Each viewer requests tiles back to back; these are tile requests, not whole dashboard loads.
Throughput is over the real elapsed span (workers finish the request they are in after 5 s).
Past 8 viewers the pool of 10 is the limit and requests queue for a connection; the slow
`workload` tile holds a connection longest. A larger pool, or the result cache
([docs/endpoints.md](../../../docs/endpoints.md#the-result-cache)), is the lever.

**Saturated pool** (`--saturated-only` reruns it alone on the data already there): of 40
requests on a pool of 2, 6 answered and 34 gave up at 150 ms. Each that gave up answered
`499 CANCELLED` and logged nothing; `pg_stat_activity` showed no statement still running a
second later; the next request answered 200. Budget: pass.

**Bundle** (`pnpm bench:bundle`; minified, gzipped; React, React DOM and Recharts left out, so
these are what the library adds, not an app's whole download): `derive-dashboards/react` 65.0 kB
on first load and 6.8 kB later (the drill panel, on first drill); with
`derive-dashboards/recharts`, 75.5 kB and 13.8 kB.

**Browser:** the Acme sample (PGlite, 3,000 tasks, not this million-row database) drew all 11
tiles 225–283 ms after navigation across 5 reloads in Chrome (Aside); the script and its raw
timings are in the round's evidence folder, not here, since they depend on that browser.

What these numbers do not separate: the library's own time from Postgres's. The overhead bench
above measures the library alone (p95 0.35 ms per tile), so nearly all of each tile's time here
is the database's.

### What this shows to fix

- **`workload`** (the top 5 assignees by count, each split by its top 2 priorities, the rest as
  Other) is the one tile over budget, ten times the others: the Other bucket re-ranks names
  under the case-folded comparison inside one statement over every row.
- **`created`** (a zero-filled weekly series over 90 days) is next, within budget at 182 ms.
