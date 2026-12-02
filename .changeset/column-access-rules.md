---
"derive-dashboards": minor
---

**Access rules that follow the column, and an option to ask `can` of whoever reads.**

**`sensitive` now follows the column (on for everyone; it only refuses more).** A member marked `sensitive: true` makes its column sensitive, and every other member of that source that can show the column's values is refused with it: a second dimension on the column, an `expr` or a bucket over it, a `ref` to it through a join, a field `shownAs` it, and a `min`, `max`, `sum`, `avg` or `percentile` over it (a ratio follows its parts). A count and a count of different values still answer how many, to everyone. `access.sensitive` is asked about the member you marked, never about one the rule found, so a function that names one member keeps working. The rule holds however a member is read (grouped, listed, filtered, searched, ordered, measured) on every path: free queries, a dashboard's tiles, the rows behind them, a filter's list (its own written list too), drills, `/meta`, the agent tools, and draft edits.

What a host should check before upgrading:

- **Members derived from a sensitive column are now refused** to viewers `access.sensitive` does not allow, and to everyone when you give no `sensitive` function. If a tile, a filter or a records view relied on one, allow the role in `access.sensitive` or stop marking the column.
- **The model check refuses more.** `records.columns`, `records.order` and `records.title` may not name a dimension that reads a sensitive member's column (`RECORD_COLUMN_SENSITIVE`, `HINT_INVALID`), and a member's own name may not start with `dd_` (`NAME_INVALID`). `derive-dashboards check` names each.
- **Draft edits ask `access.sensitive`.** A viewer refused a member can no longer add or change a widget, a filter or a lock that reads it, nor restore or copy a version that does.
- **A drill lists a count's different values only by a dimension you declare on that column.** A model with only `{ kind: "count", distinct: "email" }` and no dimension on `email` no longer lists the emails to anyone (`DISTINCT_HIDDEN`). Declare a dimension on the column to list them, to whoever may read it.
- **Rows are not listed to a viewer kept from the source's key.** Rows page in key order, so where a sensitive member reads a key column, Records answer `RECORDS_DENIED` (and `/dashboards/records`, `/query/records` a 403) for a viewer the host does not allow it. Viewers it allows keep the opaque item id.
- **`can` and `sensitive` are asked only about members you declared**, by their own source's id. A drill used to ask `can` about its own fields (`task.dd_bucket_hours`, `lead.dd_distinct_emails`) and about a joined spelling (`task.team.name`); it now asks about the member each stands for (`task.hours`, `team.name`). A `can` that matched those spellings should match the declared ids.
- A drill opens only for a viewer who may read its tile, whoever drew the link.

**`access.everyRead: true` (new, off by default).** Without it nothing changes: a dashboard's own tiles run under `view` on the dashboard. With it, `can` is asked `view` on each source and member for the person reading, on every read by reference: tiles (stored, in code, hosted), `/dashboards/records` (its columns, its order and the fields on the source's key), a filter's list and a tile narrowed by a pick, a drill (the fields its tile shows included), and every agent op. A tile its reader may not read is refused with `FORBIDDEN`, naming the member; the other tiles answer. An editor needs `view` on what a lock they set reads. The host is asked about each source and member once in a request.

Not followed, and written down as such in the docs: a column a source's own `sql` computes from a guarded one, and a second source over the same table (mark each field); the model's own fixed filters (`where`, segments, row policies), which are not reads; and a dashboard's own words (titles, written filter values, its lock), which travel with its document. Masking a refused column in place of refusing its tile is not in this release.
