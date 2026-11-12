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
- **The oracle.** The reference answer every database engine must match. Today it covers the
  filter truth table.

## Develop

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm lint
```

## License

MIT
