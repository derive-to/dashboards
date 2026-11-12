# Derive Dashboards

Open-source embedded dashboards for your product. Built by [Derive](https://derive.to).

You describe your data once, as a model in code. Your users then build, filter and share
dashboards inside your app, and every query runs under your tenancy and row-access rules.

> **Status: early.** This repository holds the first contracts only. Nothing here is
> published or ready to use yet.

## What is here today

`@derive-dashboards/core` has no I/O and no framework. It holds:

- **The model.** `defineModel` declares sources, measures, dimensions, joins, tenancy and row
  policies as plain data. `validateModel` checks it without a database. Every source must say
  how it is tied to a tenant and which rows a viewer may read. There is no default.
- **Typed member ids.** `"job.spend"` type-checks and `"job.spned"` does not, in queries,
  filters and orders.
- **Filters and queries.** One filter tree and one query shape, each with a stored form
  (with editing ids) and a wire form (the one that runs).
- **The access kernel.** `effectiveFilter` builds the filter that runs: tenant, row policy,
  locks, required filters, the query, then plugin additions, all joined by AND.
- **The oracle.** The reference answer every database engine must match. Today it covers the
  filter truth table.

Start with the [quick start](docs/quick-start.md), then [concepts](docs/concepts.md). The [behaviour inventory](docs/behaviour-inventory.md)
lists every behaviour the first release must cover.

## How correctness is checked

Strongest first. [AGENTS.md](AGENTS.md) has the rules.

1. **Types** make wrong states impossible to write.
2. **Proofs** (`packages/core/proofs`): the filter operators are defined once and handed to an
   SMT solver, which proves each rule for every possible value.
   The access rules (tenancy, row policy, locks, plugins can only narrow) are also proven in
   **Lean** (`lean/`), and the TypeScript is compared with the Lean model case by case.
3. **Laws** (`packages/core/laws`): equations checked on every combination of a small world
   of values, or on generated inputs.
4. **Example tests**: one case per validation rule.

Dates and time zones use TC39 Temporal with the IANA zone database: buckets, ranges and
comparisons are checked in nine zones chosen for their daylight-saving and offset quirks, and
on hand-worked New York clock-change days.

Case-insensitive text uses Unicode 16 simple case folding, generated from the Unicode data
in `data/unicode/` and checked in CI.

## Develop

```bash
pnpm install
```

```bash
pnpm check
```

## License

MIT
