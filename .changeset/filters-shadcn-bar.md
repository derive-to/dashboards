---
"derive-dashboards": minor
---

Filters: a Linear-style filter bar any app installs with one shadcn command
(`npx shadcn@latest add ./node_modules/derive-dashboards/dist/registry/filter-bar.json`). The
provider takes `components={{ FilterBar }}`; `useFilterFields` and `useControlValues` serve custom
bars. `/meta` dimensions now carry `tones`, `buckets` and `unit`; lookup values come back in the
model's declared order; a filter pick with `set` or `notSet` takes no values, so a bar can offer "None". `FilterBarProps` gains the dashboard's `timezone`. Breaking for hosts on the branch-only `filterBar` prop: use
`components={{ FilterBar }}`.
