---
"derive-dashboards": minor
---

Widgets of your own, and editing that keeps every change.

- `defineKind` (new entry `derive-dashboards/kinds`) says what a widget of yours is: its options as any Standard Schema, the queries it asks and what a new one starts as. The server checks it (`deriveDashboards({ kinds })`), and `kindView` draws it (`<DashboardsProvider kinds>`), edited in its tile, on a page of its own, or in the builder. It may read its own rows (`useData`). `useTable` and `ColumnMenu` edit a table's columns, the library's and yours alike.
- The editor: rows, width presets, stacking, arranging a whole tab, selecting several widgets, moving to a tab, a description, filters edited in a panel, a list of steps, Undo after a publish, and a preview. An edit waits through a lost connection or a reload, and two people who change different things both keep them. `useDashboardEditor` edits from anywhere under the provider.
- `mirror` keeps a table of your own in step with the library's in one transaction, and `dashboards.store().saveDocument` saves a whole document as a version.
- An agent may work on its person's open draft (`forPerson: true`).
- `createTables` adds a table, `dd_dashboard_unchanged`, and two nullable columns: `dd_dashboard_version.edits` and `dd_dashboard_draft_command.by_id`.
- Deprecated, and still working: `renderers` for a kind of your own, `drawsItself` and `withQueries`. Use `defineKind`.
- The builder offers only the grains a range can be drawn by, takes up to a day of minutes, and a CSV writes minutes and hours in the dashboard's time zone.
- A relative range may be `rolling: true`: counted back from now, not from where a unit starts. A range of minutes or hours counts up to 10,080.
- Fixed: `charts-react/chart-unlayered.css` closed one brace too many, so a strict CSS build refused it.
