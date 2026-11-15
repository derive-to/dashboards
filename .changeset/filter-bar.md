---
"derive-dashboards": minor
---

Filters: every dashboard now has a modern filter bar by default, with no extra packages. One
chip per filter (field, is or is not, values, remove), the first four unset filters on the bar
and the rest in a Filter menu (F) that reads typed words ("stat rev", "last 90"), a searchable
value list with None, date presets with a two-month calendar read in the dashboard's time zone,
number ranges from the model's buckets, Undo, Reset, and a one-row bar with a sheet on phones.
Its styles are `dd-fb-*` classes and `--dd-fb-*` variables in the `derive-dashboards` layer, so
any host CSS wins. `FilterBar` takes `pinned`, `icons`, `renderMark` and `formatValue`; its words
are `messages.filterBar` (`ENGLISH_FILTERS`), and date presets use `messages.range`, whose
English now says "Today", "Last month" and "Previous 3 months". `filterRules`, `Popover`,
`useFilterFields` and `useControlValues` serve custom bars, and the provider takes
`components={{ FilterBar }}`. `npx derive-dashboards add filter-bar` copies a shadcn/ui version
into a shadcn app.

The react part now declares `react-dom` as a peer. `/meta` dimensions carry `tones`, `buckets`
and `unit`; lookup values come back in the model's declared order; a filter pick with `set` or
`notSet` takes no values. `FilterBarProps` gains the dashboard's `timezone`.

Breaking: `theme.css` is light unless the host sets `data-theme="dark"` (or `"system"` to follow
the viewer's OS) on `<html>`; it used to follow the OS by default. A dashboard that cannot load
shows the handler's reason for a refusal instead of a retry button.
