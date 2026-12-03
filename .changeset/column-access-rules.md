---
"derive-dashboards": minor
---

**Access rules that follow the column, and an option to ask `can` of whoever reads.**

**`sensitive` now follows the column (on for everyone; it only refuses more).** A member marked `sensitive: true` makes its column sensitive, and every other member that can show the column's values is refused with it: a second dimension on the column, an `expr` or a bucket over it, a `ref` to it through a join, a field `shownAs` it, and a `min`, `max`, `sum`, `avg` or `percentile` over it (a ratio follows its parts). A count and a count of different values still answer how many, to everyone. `access.sensitive` is asked about the member you marked, never about one the rule found, so a function that names one member keeps working. The rule holds however a member is read (grouped, listed, filtered, searched, ordered, measured) on every path: free queries, a dashboard's tiles, the rows behind them, a filter's list (its own written list too), drills, `/meta`, the agent tools, and draft edits.

**What a mark covers.** A mark makes columns of the marked member's own source sensitive, and only those. A field marks its column; an `expr` marks each column in it. A measure marks the column it reads, whatever its kind: a marked sum over `amount` makes `amount` sensitive, and so does a marked count of its different values. A `ref` marks the columns of its own source its join matches rows by. A mark never crosses to another source: marking `task.ownerId` (shown as the owner's name) keeps that field back and leaves `person.name`, and `person`'s model check, as they were. To guard the name wherever it shows, mark `person.name`.

**`hidden` means what it meant in 0.29.0.** It keeps a field out of lists and is not access: a hidden field answers when named by its id. A hidden field on a column still keeps that column out of what a drill lists row by row (a measure's values, an item's key and link), as before; a hidden expression or measure over a column keeps nothing back.

What a host should check before upgrading. Each is a difference from 0.29.0 with no change to your options:

The model check (`derive-dashboards check` names each; a model that fails does not start):

- `records.columns` and `records.order` may not name a dimension that reads a sensitive member's column (`RECORD_COLUMN_SENSITIVE`), nor `records.title` (`HINT_INVALID`).
- **`drill.prefer` may not name one either (`DRILL_PREFER_SENSITIVE`)**: before, only a dimension marked itself was refused; now also one that is sensitive only by its column (an `expr`, a bucket, a second field, a `ref`).
- A member's own name may not start with `dd_` (`NAME_INVALID`).

What viewers see:

- **Members derived from a sensitive column are refused** to viewers `access.sensitive` does not allow, and to everyone when you give no `sensitive` function: in tiles, filters' lists, `/meta`, `/meta/values`, drills and the agent tools. If a tile, a filter or a records view relied on one, allow the role in `access.sensitive` or stop marking the column.
- **Default Records columns leave out every field sensitive by its column, for everyone**, viewers `access.sensitive` allows included (a source with no `records.columns`). Rows are shown to everyone who sees the tile, so they never carry one.
- **Rows of a source whose `time` is sensitive come in key order, not newest first**, for everyone (a source with no `records.order`). The model check refuses a sensitive `records.order`; a source's `time` is not refused, and no longer orders its rows.
- **Rows are not listed to a viewer kept from the source's key.** Rows page in key order, so where a key column is sensitive, however it was marked (a field on it, an expression, or a measure that only counts it), Records answer `RECORDS_DENIED` (and `/dashboards/records`, `/query/records` a 403) for a viewer the host does not allow it. Viewers it allows keep the opaque item id.
- **A drill lists a count's different values only by a dimension you declare on that column.** A model with only `{ kind: "count", distinct: "email" }` and no dimension on `email` no longer lists the emails to anyone (`DISTINCT_HIDDEN`). Declare a dimension on the column to list them, to whoever may read it.
- A drill opens only for a viewer who may read its tile, whoever drew the link. Its summary says whether its rows open for the person asking (`can.items`), and a small group they may not list opens on its Breakdown.
- A filter's own written list is not served for a field the model no longer has (400 `QUERY_INVALID`).

What editors can do:

- **Draft edits ask `access.sensitive`.** A viewer refused a member can no longer add or change a widget, a filter or a lock that reads it, nor restore or copy a version that does, its own filter for a source (`scope.bySource`) included.
- **A publish, and a draft moved onto a newer version, are checked again.** Whatever the draft changes from the published dashboard must read nothing sensitive for its author as their access stands then. A draft opened before this release that holds a widget, a filter or a lock on a member its author may not read is refused with `FORBIDDEN`, naming the member, until that change is dropped; the draft stays as it is. The same lock is checked each time its author reads the draft.
- **A filter added to a draft is asked about by the id its field's own source declares**, and needs `view` on the name the field is shown as (`shownAs`), which its list would show.

What your `can` and `sensitive` are asked:

- **Only about sources and members you declared**, by their own source's id. A drill used to ask `can` about its own fields (`task.dd_bucket_hours`, `lead.dd_distinct_emails`) and about a joined spelling (`task.team.name`); a filter edit and `/meta/values` asked about a field as the request spelled it. Each now asks about the member it stands for (`task.hours`, `team.name`). A `can` that matched those spellings should match the declared ids.
- `/meta/values` asks about the member's source and the member, once each, and names the member it is refused for. It asks about no measure.
- `/query/records` with no `order` needs `view` on the field the source's own order reads, as it does on one named in `order`.
- A drill of a count of different values asks about the field its values are listed by when it makes its summary, not only when the list opens.
- `/meta` still asks about a source first and skips hidden members; a `can` or `sensitive` that throws for one source or member now withholds that one and tells `onError`, where the whole listing failed before.

A host with its own data layer or query engine:

- **A list of a field's values, and a lookup of the names a field is shown as, are counted by the library's own row count (`dd_rows`)**, not by a measure of the source, so they need no grant on one and a source needs no plain count for them. A `customSource` sees a `count` as before. A `queryProvider` is asked for `<source>.dd_rows` in those two reads, as it already is in a drill: answer it as the number of rows.

The agent tools:

- A member the viewer may not read, asked for by its id or short name, answers `FORBIDDEN`, naming it (before: "There is no measure ..."). A name that is no member still answers `QUERY_INVALID` with the names that would work. A denial no longer ends with "Fix the input and call again".

**`access.everyRead: true` (new, off by default).** Without it nothing changes: a dashboard's own tiles run under `view` on the dashboard, and your `can` is asked exactly what 0.29.0 asked it on those reads. With it, `can` is asked `view` on each source and member for the person reading, on every read by reference: tiles (stored, in code, hosted), `/dashboards/records` (its columns, its order and the fields on the source's key), a filter's list and a tile narrowed by a pick, a drill (the fields its tile shows included), and every agent op. A `ref` is asked about as what it reads: the joined source and each field you declared on its label column. A field shown as another needs the field that names it and that field's source, and nothing else. A tile its reader may not read is refused with `FORBIDDEN`, naming the member; the other tiles answer. An editor needs `view` on what a lock they set reads, and a publish is checked against `can` as well. The host is asked about each source and member once in a request.

Not followed, and written down as such in the docs: a column a source's own `sql` computes from a guarded one, and a second source over the same table (mark each field); the model's own structure, which is not a read (a `where`, a segment, a row policy, and the columns a join matches rows by, so a public field reached through a join on a sensitive key shows that a match exists, never the key); counts, which answer to everyone in three forms (how many rows, how many rows have a value, how many different values); a dashboard's own words (titles, written filter values, its lock), which travel with its document; and the filters you add yourself (`compose.required`), which are in each answer's receipt with their values. Masking a refused column in place of refusing its tile is not in this release.
