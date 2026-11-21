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
- **Workload:** the Acme overview dashboard, 11 tiles (numbers, a limited ranking with Other
  and total, a top-5 split by its top 2 with Other (`workload`), a zero-filled monthly series,
  a percentile, a ratio-style average) for 4 people (an admin, a team member under a row
  policy, another tenant, and an agent acting for the admin): 44 tile requests in rotation.
- **Time storage:** `timestamptz` for tasks and `date` for invoices.
- **Runs:** 500 warm-up requests, then five rounds of 600, one at a time, on one Node process.
  p95 is the median of the rounds' p95, so one round hit by a pause elsewhere on the machine
  does not decide it.

## Results

| Date | Machine | Node | p50 | p95 | p99 |
| --- | --- | --- | --- | --- | --- |
| 12 Nov 2026 | Apple silicon laptop (reference) | 22.21 | 0.14 ms | 0.35 ms | 0.56 ms |
| 20 Nov 2026 | Apple M4 Pro (reference) | 22.21 | 0.29–0.34 ms | 0.83–0.97 ms | 1.03–1.35 ms |

The 12 Nov row is the 8-tile, 3-viewer workload; the 20 Nov row is the 44-request one above,
eight runs on a quiet machine (two runs while other work loaded it read p95 1.2 and 3.0 ms and
are left out). The p95 passes the gate with little room. By tile, `workload` is the slowest
(p50 0.95 ms, p95 1.37 ms), then `created` (p50 0.66 ms, p95 1.15 ms); every other tile's p95 is
under 0.85 ms. In `workload`'s profile, case-folding the kept names into each statement's
filter (`foldingOnto`, about 9%) and reading a selection for every drawn row to find the rows
that do not open (`closedRows`, about 7%) are the largest library frames. Sealing the answer
itself is about 2.5%: its base64 is written directly (`cursor-seal.ts`), 12 to 35 times faster
than one string per byte, which moved the overhead p95 by less than this bench's run-to-run
spread.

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

Commit `02ed578`, clean tree (the JSON's `source` says so), on Apple M4 Pro (14 cores, 48 GB),
macOS 26, Node 22.21, Postgres 16.11 (shared_buffers 256 MB, work_mem 4 MB). Raw:
[`results/capacity-2026-11-16-02ed578.json`](results/capacity-2026-11-16-02ed578.json), which also
names what each sample is made of. The run before the `workload` fix, at `03c40cb`, is kept beside
it: [`results/capacity-2026-11-16-03c40cb.json`](results/capacity-2026-11-16-03c40cb.json).

**Tiles, warm** (30 rounds; admin, row-policy member and the other tenant in turn; every
timing is of a 200 answer, anything else stops the bench). Budget: p95 at most 250 ms per tile.
Every tile and the drill pass.

| Tile | p50 | p95 | | Tile | p50 | p95 |
| --- | --- | --- | --- | --- | --- | --- |
| open | 55 ms | 59 ms | | byStatus | 29 ms | 30 ms |
| doneRate | 28 ms | 29 ms | | byAssignee | 49 ms | 51 ms |
| hours | 42 ms | 44 ms | | **workload** | **114 ms** | **119 ms** |
| avgHours | 42 ms | 43 ms | | statusShare | 29 ms | 31 ms |
| cycle | 27 ms | 29 ms | | revenue | 19 ms | 21 ms |
| created | 174 ms | 179 ms | | drill (Breakdown, 30; budget 150 ms) | 51 ms | 52 ms |

**First request** per tile on a new server and pool (after the fill and `ANALYZE`, so Postgres's
buffers are warm; this is the library's first use, not a cold database) is within a few ms of
warm for every tile but `open` (83 ms against 55 ms).

| Viewers at once | Elapsed | Tiles per second | p50 | p95 | Failed |
| --- | --- | --- | --- | --- | --- |
| 1 | 5.0 s | 22 | 32 ms | 116 ms | 0 |
| 8 | 5.1 s | 95 | 59 ms | 190 ms | 0 |
| 32 | 5.3 s | 95 | 292 ms | 528 ms | 0 |

Each viewer requests tiles back to back; these are tile requests, not whole dashboard loads.
Throughput is over the real elapsed span (workers finish the request they are in after 5 s).
Past 8 viewers the pool of 10 is the limit and requests queue for a connection: throughput
stays at 95 a second and the wait shows in p50. A larger pool, or the result cache
([docs/endpoints.md](../../../docs/endpoints.md#the-result-cache)), is the lever.

**Saturated pool** (`--saturated-only` reruns it alone on the data already there): of 40
requests on a pool of 2, 6 answered and 34 gave up at 150 ms. Each that gave up answered
`499 CANCELLED` and logged nothing; `pg_stat_activity` showed no statement still running a
second later; the next request answered 200. Budget: pass.

**Bundle** (`pnpm bench:bundle`; minified, gzipped; React, React DOM and Recharts left out, so
these are what the library adds, not an app's whole download), measured again on 20 Nov 2026:
`derive-dashboards/react` 73.4 kB on first load and 24.1 kB later (the drill panel on first
drill; the edit bar, review, history and widget builder when an editor opens them); with
`derive-dashboards/recharts`, 99.6 kB and 47.7 kB; with `derive-dashboards/charts-react`,
145.2 kB and 47.7 kB.

**Browser:** the Acme sample (PGlite, 3,000 tasks, not this million-row database) drew all 11
tiles 225–283 ms after navigation across 5 reloads in Chrome (Aside); the script and its raw
timings are in the round's evidence folder, not here, since they depend on that browser.

What these numbers do not separate: the library's own time from Postgres's. The overhead bench
above measures the library alone (p95 under 1 ms per tile), so nearly all of each tile's time here
is the database's.

### The `workload` tile, before and after

`workload` is the top 5 assignees by count, each split by the top 2 priorities, the rest as
Other. At `03c40cb` it was the one tile over budget: p50 594 ms, p95 1,338 ms.

- **Profile.** `EXPLAIN ANALYZE` of its main statement: the scan of the 30 days' tasks took
  28 ms; the join filter that keeps the 5 assignees took about 530 ms. For each kept row it
  compared `derive_dashboards_fold(name)` in full, `translate` over the whole case-fold table.
- **Why that test was there.** A case-insensitive `equals` or `in` first folds only the
  letters of its literals (cheap, and enough to decide equality), then also compares the whole
  fold, which adds no condition but lets an index on `derive_dashboards_fold(column)` answer
  a selective filter. The kept top N is not selective: it keeps most rows, so no index ever
  answers it, and the redundant whole fold was nearly all of its time.
- **Fix** (`02ed578`). The engine marks a limited dimension's kept filter `broad`, and a broad
  test leaves the whole fold out. Filters a person writes keep it. The wire schema refuses
  `broad`, so only the engine can set it.
- **Same answer.** The tile's rows at a million tasks equal an independent SQL count (top 5 by
  `lower(name)`, top 2 priorities, null assignee kept). In the core tests, the engine equals the
  oracle on a limited case-insensitive dimension with Other, and a filter still compares the
  whole fold; the conformance cases (291) pass. Each warm round reads as the admin, the
  row-policy member and the other tenant.
- **Result.** That statement went from 597 ms to 83 ms in `psql`; the tile, p50 594 → 114 ms
  and p95 1,338 → 119 ms. With the slow tile gone, 8 and 32 viewers went from 50 and 42 tiles a
  second to 95.

### `created`, profiled

`created` (weekly counts over 12 weeks, zero-filled) is within budget at p95 179 ms. Its plan
is an index-only scan of 440,000 rows (40 ms) and then the exact bucket of each row: epoch
microseconds from `extract(epoch …)`, which is numeric arithmetic, and the zone's offsets.
Bucketing against the week boundaries instead (`width_bucket` over a timestamptz array)
measured 55 ms against 86 ms for the same count in `psql`. It is not done here: it changes
how every time bucket is computed, which the zone and clock-change laws pin, and the tile is
within budget.
