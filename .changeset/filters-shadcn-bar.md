---
"derive-dashboards": minor
---

Filters: a Linear-style filter bar for any React app, added with one command
(`npx derive-dashboards add filter-bar`): the shadcn item in shadcn apps, else the new prebuilt
`derive-dashboards/filter-bar` with a scoped stylesheet (`filter-bar/filter-bar.css`; its UI
packages are optional peers). The
provider takes `components={{ FilterBar }}`; `useFilterFields` and `useControlValues` serve custom
bars. `/meta` dimensions now carry `tones`, `buckets` and `unit`; lookup values come back in the
model's declared order; a filter pick with `set` or `notSet` takes no values, so a bar can offer "None". `FilterBarProps` gains the dashboard's `timezone`. Breaking for hosts on the branch-only `filterBar` prop: use
`components={{ FilterBar }}`.
