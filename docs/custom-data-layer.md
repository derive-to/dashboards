# A custom data layer

By default the library reads your database itself: it writes every statement, with your
tenant, row policy and locks in each one. Use a built-in connection for Postgres or [DuckDB](duckdb.md). For ClickHouse, an API, a cache, or SQL you want to execute yourself, make the connection a **custom source**. You run the data layer; the library
still does the dashboards, editing, the result cache, the UI, agents, and every query feature
that takes more than one step.

```ts
import { customSource, deriveDashboards } from "derive-dashboards";

export const dashboards = deriveDashboards({
	model,
	viewer,
	access,
	connections: {
		// Every source of the model whose `in` is "main" reads through this.
		main: customSource({
			// Stop work when `signal` aborts; the library answers QUERY_TIMEOUT at `deadline` anyway.
			answer: (request, { signal }) => myLayer.groupedRead(request, signal),
			records: (request, { signal }) => myLayer.records(request, signal),
		}),
	},
});
```

## The one request: a grouped read

`answer` gets one kind of request, a `GroupedRead` (the type, and its JSON Schema from
`customReadSchemas()` in `derive-dashboards/core/schema` for a layer in another language):

| Field | What it says |
| --- | --- |
| `source` | The model's source name, and its `table` (with `schema`) or, for a source of its own SQL, its `sql`. A layer of its own may read by name. |
| `tenant` | The viewer's tenant by the model's tenant keys (`{ org: "o1" }`; `{}` in an app of one tenant). Use it to pick a tenant's own database or schema, or to check your own scoping. It is already in `where`, which stays the rule. |
| `calendar` | The request's zone, week start and fiscal year. A `date` column's day starts at midnight in its zone; date parts and buckets are read in it. |
| `where` | Which rows to read. **Every constraint is already in it, bound to values**: the tenant, the row policy for this viewer, every lock and required filter, the source's own `where`, the query's filters and its time range. |
| `dimensions` | What to group by: each a member of the model and how to read it (its column, a case-insensitive string, a bucket, an expression, or a value read through a join). |
| `bucket` | When present, also group by the time bucket of `grain` of the time column's instant. |
| `measures` | What to aggregate per group: `count` (rows; `distinct` values of a column; rows whose `of` has a value), `sum`, `min`, `max` (of a column, an expression, or an exact number's `terms`), `percentile` (`p`, continuous). Each may have its own `where`. |
| `restrict` | When present, only the rows whose values of `fields` form (or, with `negate`, do not form) one of `keys`. |
| `order`, `limit` | When present, the groups in this order (a dimension's key or a measure's value, nulls last, ties to the next entry), and at most `limit` of them. |

The filter tree has seven kinds of node. `{ all: [] }` is true and `{ any: [] }` is false.

| Node | True when |
| --- | --- |
| `all`, `any`, `not` | As in logic. |
| `{ field, op, values }` | The dimension's value passes `op` (`equals`, `in`, `contains`, `startsWith`, `gt`, `set`, ...). A `"ci"` string compares after Unicode case folding. |
| `{ column, op, values }` | The stored column passes `op`, compared as stored (tenant and row policy). Only a stored null is not `set`: a value that does not read as its storage (text that is no time, an invalid `Date`) is set, so the library counts it as unread. |
| `{ range: { time, from, to } }` | The time column's instant is at or after `from` and before `to`. |
| `{ exists: { join, where } }` | Some stored row the join reaches (its `on` columns equal and not null) passes `where`. A row's tenant and policy through a parent, a lock on another source, and `some`/`none` filters are all this. |

A field with `through` is read from the one row its join reaches that passes `through.seen`
(the joined source's own tenant, policy and locks); no such row is no value.

### What `answer` returns

One row per group that has at least one row: `[bucket?, ...dimensions, ...measures]`.

- A bucket is its label: the bucket's first day as `2026-11-02`, or an hour as text time.
- A dimension is its plain value. A `"ci"` dimension groups by its case fold and shows the
  least original value of its group, by code point (`"Builder"`, not `"builder"`).
- A count is a whole number (a number, digit text, a bigint, or `{ t: "int", v }`).
- An exact `sum`, `min` or `max` is decimal text at most at its scale (`"12.50"`), no value
  when no row has one. A stored NaN is the text `"NaN"`, and the query is refused.
- A float is a number; no value is `null`.
- With no dimensions and no bucket, return the one aggregate row, or no row when nothing
  matched.

`records` gets a `RecordsRead`: the same `where`, the record columns, the order (then the
source's key, ascending; nulls last throughout), `limit`, and for every page but the first,
`after`: the place of the last row of the page before. Return at most `limit` rows, only those
past `after` in that order. Each row is its cells of `columns`, then its place: its value of
each `order` field, then of each `key` column as stored. A time column or field is text time
(its instant). The library gives the last row's place back as `after` for the next page, so a
deep page costs what the first does: answer it with a keyset test against an index on the
order and key, not by skipping rows. Mind the nulls, which come last: for `created_at`
descending then `id`, rows past `(c, i)` are, when `c` is not null,
`(created_at < c) OR (created_at = c AND id > i) OR created_at IS NULL`, and when `c` is null,
`created_at IS NULL AND id > i`.
Without `records`, the rows behind a tile answer `RECORDS_UNAVAILABLE`.

## What the library does from grouped reads

Totals, ranking and the cap, Other, comparisons with an earlier period, a dimension's own
top N (segments) and its Other, formulas and shares, and filling empty buckets are all
composed from plain grouped reads; your layer never implements them. Other is a read
restricted away from the kept groups; a total is a read with no dimensions. Reads that do
not depend on each other (a query's totals and its groups, a dimension's kept rows and its
Other) are asked at once, and a stored NaN is counted by an extra `count` measure (its
`where` the decimal columns equal to `"NaN"`) on the first read of every row. The SQL engine
has faster shapes for some of these (windows, grouping sets); they stay inside it.

Every call is told the request's abort `signal` and its `deadline` (milliseconds since the
epoch), and is cut off with `QUERY_TIMEOUT` at the deadline. Answers are cached like any
other; a receipt says `provider: "custom"` and `trust: "external"`.

## Drill on your layer

Nothing new is required: a drill is more `where` on the grouped and records reads you already
answer. A drill reads the model widened with fields of its own, named `dd_...`, so your layer
sees them in `dimensions`, `measures` and `where` like any other field. Each is built from what
the model already says, so it reads only columns the model already reads:

| Field | Kind | What it is |
| --- | --- | --- |
| `dd_rows` | Measure: count | Every row of the source. The item count, for any measure. Also what counts the groups of a list of a field's values and of a lookup of the names a field is shown as, with or without a drill: the library counts those by its own row count, never by a measure of yours, so they need no grant on one. |
| `dd_value_<measure>` | Dimension: string | A sum's, average's or percentile's column as text, exactly as stored. An Item's value. |
| `dd_set_<measure>` | Dimension: boolean expression | Whether the measure's column is set: the rows a sum or an average counts. |
| `dd_flag_<ratio>` | Dimension: boolean expression | Whether a row is in a ratio's numerator (its `where`, as a `case`). |
| `dd_bucket_<dimension>` | Dimension: bucket | A number's `buckets` hint, as `< 10`, `10 to 100`, `100 or more`. |
| `dd_min_<measure>` | Measure: min | A sum's least row value, so a share is shown only when none is negative. |
| `dd_distinct_<measure>` | Dimension: string | A distinct count's column as text. The model has it only where it declares a dimension on that column, and a drill reads it only where that dimension is a time: any other dimension lists the values itself, without the empty one. With no dimension on the column, nobody lists a count's values. |

A Breakdown is a grouped read with `limit` and Other; a step is `field equals value` (`notSet`
for the empty value); Other of a limit is `not` of `any` of the kept groups; a ratio's Items read
its denominator's `where`. Two rules matter more than they do for a tile:

- **Your records key must be unique within the `where`.** Items page by keyset on the order and
  then the key. A key that repeats inside a drill's rows shows a row twice or skips one.
- **Order values round-trip at full precision.** Each records row ends with its place (its order
  values and its key, as stored). An exact number rounded or a time cut to milliseconds starts
  the next page in the wrong place.

A layer without `records` still drills: Breakdown and Over time work, and Items say they are
unavailable (`RECORDS_UNAVAILABLE`). The conformance kit below asks the reads a drill sends,
over the model a drill reads: a measure's own `where`, Other with a kept set (the empty value
in it and kept), a ratio's rows flagged by its numerator, distinct values without the empty
one, an exact sum with its least value, each item's value as stored, and records paged two at a
time through rows that tie on their order.

## Safety: on this path you own it

The library binds every rule into `where` and checks its plan before each call, but **your
code applies `where`**. A layer that drops a node, reads a joined row without its `seen`
filter, or groups before filtering shows a viewer rows they may not see. Prove it before
you ship, and in CI after every change to the layer. The kit includes a viewer of the other
workspace, so a layer that skips the tenant fails by name:

```bash
derive-dashboards check --conformance ./dashboards.conformance.ts
```

```ts
// dashboards.conformance.ts
import type { DATASET } from "derive-dashboards/core/conformance";
import { source } from "./dashboards";

export { source };

/** Fill a scratch copy of your store with the kit's rows before the cases run. */
export async function load(dataset: typeof DATASET) {
	await scratch.exec(dataset.sql); // Postgres DDL and INSERTs; or use dataset.tables (rows by table)
}
```

The kit (`checkConformance` in `derive-dashboards/core/conformance`) asks about 690 cases of
its dataset (two workspaces of Derive's own schema) through your source: every query shape
above, every kind of measure, members through joins, the reads a drill sends, by five principals (two owners whose
row policy differs, a member and a public link with no rule, and an owner of the other
workspace), under locks on the fact and on a joined source, in two calendars. Each answer is
compared with the oracle's on the same rows; a mismatch names the case and both answers.

## Starting points

`memorySource(tables)` in `derive-dashboards/core/conformance` is the reference grouped read:
plain group-by and filter over rows in memory, a few hundred lines that pass the kit.
Read it as a specification, or wrap it for a small dataset. A layer in TypeScript can use the
same helpers it does: `leafHolds` (the filter operators' truth table), `timeValue` (a stored
time as an instant), `bucketLabel`, `foldCase` and `compareValues` (code-point order).


## Read budget and sharing

Set `concurrency` on `customSource` to limit grouped and record calls.
Create the source once and reuse it across requests so the limit is shared.

When a source returns repeatable results during a tile request, list its
connection name in `query.shareReads`. For example, a custom source over an
immutable snapshot can share reads. A connection built from the active
request, a SQL connection, or a source that charges or audits each call
cannot opt in. The kit retains up to 128 grouped reads and about 1 MiB per
request. Each widget still gets its own drill origin and permissions.

## Your own query engine: several reads at once

A `queryProvider` answers one read at a time. A page of tiles asks many reads, and many differ
only in their measures (a count and a sum by the same groups, under the same filters). Two
options let the library ask them together; a provider that sets neither works as before.

```ts
queryProvider({
  answer,          // one read; also how a read is asked again alone
  combines: true,  // reads that differ only in their measures may be asked as one read
  answerMany: (reads, context) => engine.run(reads.map(toQuery)), // one answer or Error each
});
```

- **`combines`.** The library merges reads that share everything but their measures into one
  read: its measures once each, named `m1..mn`, with no labels and no calculations, and cuts each
  read's own columns back out. Read the levels to answer from `read.wants`, not from the query.
  A measure's cells, and the rows (which groups, their order, the cut at `limit` and `maxRows`,
  `truncated`), must not depend on the other measures the read carries, and a measure's own filter
  must not change which rows there are. A level the read did not ask for is not read, so
  answering more changes nothing.
- **Which reads are merged.** Reads must also order their rows the same way: the same order
  (each entry's dimension or measure, and its direction), or, with a dimension and no order, the
  same first measure. Reads merge in the order
  they come while the merged read holds at most 20 measures; a read that would pass that starts a
  new merged read, and no read is ever split. A read is never merged when its dimension keeps its
  own top values (a limit, a ranking or Other), its order names a calculation, or it has no
  measures or more than 20.
- **`answerMany`.** DataLoader's batch contract: the answers in the reads' order, one each, a
  read's answer or an `Error` that fails that read alone. A call that rejects, throws or gives a
  list of another length fails as a whole.
- **When something fails.** A merged read that fails in any way (its call, its shape, a cell one
  of its reads cannot read) is followed by each of its reads asked once alone through `answer`, so
  one read never fails for another's measure. A read past its deadline, or a request that went
  away, is never asked again. `answer` and `answerMany` must only read.
- **Connections given as functions.** A request's reads queue by connection name, and one call
  sends them through whichever provider asked first: a function connection must return an
  equivalent provider each time it is called in one request.
- **Timing.** A request's reads wait `query.batchWaitMs` (default 10 ms) from the first one before
  they are sent. Set `query.concurrency` up to 50 so every tile of a request is reading at once.
- **Fewer groups in one read.** An engine that groups by at most so many columns in one read
  says so with `groups` (the time bucket among them): `queryProvider({ answer, groups: 6 })`.
  Slices for local answers are grouped by no more, and a tile that needs more is the server's.
  It is a whole number, 2 or more.
- **Check it on your own data.** `checkProvider(provider, { model, reads })` from
  `derive-dashboards/core/conformance` asks each read alone and then together, with no fallback,
  and gives every level that differs. Run it in CI on a snapshot of your data.
