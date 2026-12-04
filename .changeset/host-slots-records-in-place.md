---
"derive-dashboards": minor
---

**A list can show its records in place.** A `list` widget with `display.records: true` lists the rows behind its answer instead of its groups, as its drill's Items do: more on request, each opening as the host opens it (`onItem`). The drill's code loads only when a tile lists records.

**A widget can carry a line under its title.** `description` on a widget is drawn under the title, muted, at most two lines.

**A host can add its own tile menu and value icons.** `components.TileMenu` is drawn after a framed tile's own actions (Rows, CSV), with the tile's widget and id. `components.ValueIcon` is drawn before a dimension's value in a table's rows, with the dimension's model member and the value, for a platform's logo or a person's avatar. Either draws nothing where it returns null.

**A dashboard can keep its saved tile heights.** `<Dashboard tileHeight="saved">` draws each tile as tall as it was saved, filling its rows and scrolling inside, for a host whose people arranged the page to a height. The default, `"content"`, is as before: a tile as tall as what it holds.

**Small multiples shade marked spans.** A span (`events` with a `to`) is shaded in every panel, unnamed: a panel has no room for its name. A list of records has no Rows or CSV of the count it reads them through.

**The builder fits a host's own engine.** A provider that answers no Other (`other: false`) is no longer refused a group's own Other: its top values show without it, the meta says so (`other: false` on the source), and the builder offers no Other there. The builder's Group by offers only fields Breakdown offers (not `drill: false`), and holds back a member that takes a parameter until it can ask for one; the meta carries both (`drill`, `params`). A filter's values that are ids show by their names, in the list and in the filter they make; `/meta/values` takes `keys` for that, as `/dashboards/control-values` does.

**A measure can turn its drill off.** `drill: false` on a measure keeps its values from opening a drill, as it already does on a dimension.

**Smaller fixes.** A tile with no chart is exactly as tall as its rows. A note on a span of time covers whole buckets, and runs of unusual points read as one. End labels draw a dotted leader to their line. A tile's actions show a focus ring from the keyboard. A phone reads tiles in the order they are drawn. A ring needs at least three columns. The number title's ink is a token, `--dd-number-title-ink`.

**A host can hold the builder's state.** `WidgetBuilder` takes `state` and `onStateChange`
(`builderState(widget)` makes one, `builtWidget(state)` is the widget it saves), so a host keeps
the widget being built in an address, undoes a change or lets an agent make one. `onSave` and
`onCancel` are optional: a host that saves with its own button gets a header of the title alone.
`filters` takes a host's own filter editor, drawn over the preview in place of the Filters
section, for an engine that filters in its own words.

**A cut list of values says so.** `/meta/values` answers `more: true` when a host's query engine answered a cut list (`truncated`), and where a search finds nothing in it the builder's value picker says "Try a longer search.", never that there are none.

**The builder edits more of a query.** A measure takes a name of its own, a filter of its own (the rows it alone counts) and a place among several (drag, or the arrow keys). Over time picks the period to compare with. A new Sort and rows section orders a grouped tile's rows by one entry and keeps the first of them. The widget's description is typed under its title. `useBuilder` gives the same changes as functions: `renameMeasure`, `moveMeasure`, `setOrder`, `setLimit`, `setDescription`, and `addFilter`, `removeFilter` and `setFilterMode` with a `measure` to scope them.

**A group takes a name of its own.** A dimension entry of a query takes `label`, as a measure does: its column says it. The builder edits it under the group, and `renameGroup` does the same.

**A host adds to the builder's sections.** `WidgetBuilder` takes `extras` (`measures`, `groups`, `options`): each is given the builder and drawn under the kit's controls. `addMeasure` and `addGroup` take the parameters and the label an entry is added with, so a host adds a member that takes a parameter by the name it should show.

**A number's target can be typed.** Beside the entry a target names, the builder takes a figure: it becomes a calc of that one number (`setFigure`, `figureOf`).

**Builder fixes.** Removing the entry the rows are ordered by removes that order too. A measure's own condition reads its values by name. A held builder builds its next change on what the host holds, so a change the host declined is not built on. A bar whose query gives its rows an order follows it. `/meta` still answers when a source's connection cannot be looked up.

**More builder fixes.** The same measure can be added twice, as two slices each with a name and a filter of its own. `widget.update` takes `description` (empty removes it), so an edited widget keeps the description typed in the builder, and the preview shows it. A calendar drawn by another grain is offered its days. A value list's labels match numeric ids. The title and the description show a solid line in the text's ink while the cursor is in them. `copyJson={false}` leaves the JSON button out, and a `state` given with no `onStateChange` is shown as it is. `setLimit` keeps at most 10,000 rows, and `setOrder` keeps any order written behind the first.

**A typed target stands on its own.** A figure typed for a number's target is a calc under the option's own id, so a calc a person made is never changed or removed as one; it goes when the target names an entry instead or the kind takes no target. A number of one measure offers the target as its figure alone. A condition on a field the viewer's listing does not hold is kept as written, never shown as a raw id and value. A `state` given with no `onStateChange` makes the builder inert.

The builder's value picker is one list that scrolls: a row per value with a check beside each chosen one, the chosen ones first so a search never hides them. In a filter group, each condition is judged by itself: one on a field the listing does not hold is kept as written while the one beside it stays editable.

**Fewer words in the builder.** An option's help is on hover, not under it; empty sections say nothing; a measure's filter has no heading; a part the builder cannot edit is a lock and "Built in". Option names are shorter ("Full numbers", "Lock date range", "Main number").

**How a value is written, and what it is compared with.** A measure or a calc takes `places` (0 to 6 decimals) and `durationUnit` (day, hour, minute, second); the one writer of numbers honours both, so tables, headlines and labels agree, and the builder sets them on a measure. `time.compare` takes `{ back, unit }`: the same span a count of units back. A group can hide its empty values. `WidgetBuilder` takes `keptLocked` (a part of a filter it cannot edit cannot be removed) and `onResult` (each answer the preview draws). `favorites` lists a host's favorite fields first in the Group by search, with a star on each row.

**Narrow, never widen.** Hide empty, and a condition added beside a locked part whose top matches any, AND the new condition around the filter (`narrowed`). A favorite this person cannot change shows a plain star (`canToggle`); stars toggle on click, so the keyboard reaches them. A comparison's count back is capped at `COMPARE_BACK_MOST` in the schema and the builder, and one unit reads singular. The picker's keyboard hint is on hover.

A dimension can say `total: false` (its values have no total that adds up); `/meta` passes it on and the builder asks no Total row when grouping by it.

**From the full audit.** Under `places` the writer keeps its own two rules (a slight change keeps its direction; a value that is not zero never reads as zero), places past 0 to 6 are taken as the nearest end, a table keeps the places a person set, and an axis keeps the unit it steps in. A calc of a constant can read as an entry (`readsAs`): the builder's typed target reads in the main value's unit and scale. `total: false` on a field a join away is honoured, and removing it brings the Total row back. `/meta/values` names numeric ids, asks a number field's keys as numbers, and the builder asks names in turns of 200. `description` is capped at `DESCRIPTION_MOST` (280) in the schemas. A locked group under any or none takes no more conditions, a kept leaf on a field the viewer cannot see never shows its id, the compare count follows a change made elsewhere, the favorite star sits beside its option, and an empty or inverted note span draws no band. `TypedQuery` dimensions take `label`.

**From Sol's audit.** A list of records in place starts again when its answer changes, so a refreshed tile never keeps the old rows. A comparison whose ends both clamp to one short month's last day keeps its length instead of reading nothing. A typed target never takes a host's own calc of the same id: it types beside it (`target__figure_2`), and only a figure its option named goes when the option stops naming it. On a phone, a dashboard with saved heights holds a tile to them, at most 70% of the screen. A note's span finds its buckets by halving and its day start near the zone's own midnight. The builder's `nothingToSet` message is gone: a kind with no options of its own shows only the shared ones.

**From the confirming round.** `readsAs` is typed as the wire's aliases and drops where its entry is gone; a calc's own `format` comes first. A typed figure is the builder's only as a bare number under a figure id read beside an entry, so a host's calc of that id is never overwritten, hidden or removed; removing the measure it reads beside moves it to the first one left. The target field waits for the preview to know its scale, and shows what was typed (57, not 56.99999999999999). A comparison with times whose ends clamp to one month end keeps its length. Exact decimals that are not zero never round to zero under `places`. A saved tile on a phone is held to its height over the phone minimum. Removing a group brings Total back only where that group was why there was none. A kind's missing prerequisite is said to a screen reader; the offers under it show it.

**From Sol's re-check.** A typed figure carries `typedFor` (stored only, never on the wire): only such a calc is the builder's, so a host's calc is never taken for one, whatever its id or `readsAs`. The target field takes a figure only once the preview has answered the same value it reads beside, never one an earlier measure under that alias answered. Removing a measure moves only a typed figure to the first one left; a host's calc keeps what it says. A query written with `total: false` keeps it when a group goes.
