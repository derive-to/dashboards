# Behaviour inventory

Every user-visible behaviour of the dashboards, query builder ("Explore") and editor that this
library replaces, written as one sentence and one test idea. The widget builder covers what the list calls
Explore. It is a checklist for the
rewrite, not a specification: the engineering plan decides how each one is met, and some are
deliberately changed. No code was carried over; this list is the only thing taken from the
existing product.

## Viewing a dashboard

- A dashboard opens on its saved filters, date range and variable defaults. Test: open a saved dashboard in a fresh session and check that the bar shows the stored values.
- Before the dashboard loads, a placeholder grid with the page's real chrome is shown, so the page does not jump when content arrives. Test: slow the dashboard fetch and check the layout does not shift when it resolves.
- Each widget's loading placeholder has the shape of its chart type and sits in the widget's real grid slot. Test: delay one line chart and check its skeleton is line-shaped and the same size as the loaded card.
- Refresh makes every widget skip the cache and resets the "Updated Xm ago" label. Test: press Refresh and check each widget query asks for fresh data.
- "Updated Xm ago" is based on the oldest result among the widgets on screen. Test: serve one widget a 10-minute-old result and the rest fresh, and expect "Updated 10m ago".
- After the dashboard is saved, the first view never shows a widget result computed before that save. Test: save an edit, reopen, and check no widget result is older than the save.
- One failed widget does not stop the others from loading. Test: make one widget's query throw and check its siblings still render.
- Done (drill-in): Clicking a chart bar or point opens the list of records behind that mark. Test: click one bar and check the record list's filter equals that bar's group value.
- Done (drill-in): A click on a line that is not a measure of the widget, or on a mark with no rows behind it, does nothing. Test: click a comparison line and expect no drill.
- Done (drill-in): A drill is titled with a group's display name, not its internal id. Test: drill into a person-grouped bar and check the title shows the name.
- Done (drill-in): Clicking a table row drills in the same way as clicking the matching chart mark. Test: compare a row's drill filter with the same bar's.
- Done (drill-in): Clicking a pivot cell drills into that row-and-column combination; a row label or row total drills into the whole row. Test: click a row total and check only the row value is in the drill filter.
- Time charts can mark unusual points; hovering a marker states the value against its usual range. Test: seed a spike and check the marker text.
- Anyone who can view a dashboard can add, edit and delete notes on chart points. Test: as a view-only user, add a note and reload.
- When two people edit the same chart note at once, the second save is refused with a message, and saving again overwrites. Test: edit a note in two sessions and save both.
- Deleting a chart note shows an Undo. Test: delete a note, click Undo, and check it comes back.
- A filter the page cannot apply stays in the bar, marked "Not applied on this page". Test: add a filter for a field the dashboard's data lacks.
- A widget that a dashboard filter cannot reach shows that the filter was not applied to it. Test: add a filter its source lacks and check the widget's line.
- When a dashboard filter reads the viewer's own values ("my teams"), a line under the bar says what those values are for the current viewer. Test: open as two users and compare the lines.
- The dashboard list has three sections: mine, shared with me, and organization; each card shows owner, widget count and last update. Test: create, share and org-share three dashboards.
- The dashboard list can be searched and sorted by most recently updated. Test: search a partial name and check the order.
- Dashboards can be put in named groups; a group page shows its dashboards as reorderable tabs. Test: move two dashboards into a group and reorder.
- A widget saved under an old chart-type name still renders and still saves. Test: load a widget with a retired type name and save.
- A widget can be opened in Explore from its menu. Test: choose it and check Explore loads the same query.
- Exporting a chart only ever exports the current result. Test: change drill state, export while loading, and expect no export.

## Filters and controls

- A dashboard's filter bar applies to every widget whose data source can apply that filter. Test: add a filter and check it reaches compatible widgets and skips the others.
- One shared filter chip can narrow widgets from two data sources, mapped to each source's own field. Test: set a shared chip and check both sources narrow.
- A widget can opt out of the dashboard filters; required and locked filters still apply to it. Test: opt a widget out and check only the locked filter applies.
- A widget keeps its own filter, and the dashboard filters are ANDed on top of it. Test: give a widget its own filter plus a bar filter and check both apply.
- A widget whose own filter and the dashboard filter cannot match anything together is flagged before it is added. Test: add a widget filtered to source A onto a dashboard filtered to source B.
- A saved search can be the dashboard's fixed scope that viewers cannot remove. Test: set one and check a viewer has no control to remove it.
- A fixed scope that cannot express one of the widgets is refused when the dashboard is saved, created or duplicated. Test: scope a dashboard with an inexpressible widget.
- A fixed scope that cannot be read refuses the widget; it never shows unscoped data. Test: revoke access to the scope and check widgets error rather than widen.
- Changing the fixed scope must be sent together with the filters, or the save is refused. Test: send a new scope with no filters.
- An editor can hide the filter bar from viewers; the saved filters still apply. Test: hide it and view as a viewer.
- A viewer can filter one widget for themselves; the change lives in the URL and is marked "Changed for you · Reset · Save to widget". Test: change one widget's filter, reload, and check only that widget changed.
- Only editors see "Save to widget" on a viewer's widget filter. Test: compare as an editor and a viewer.
- A link that names a widget filter for a deleted widget still opens cleanly. Test: open a URL override for a removed widget id.
- Filter conditions with no value picked are ignored, so a freshly opened dashboard does not read as changed. Test: save an empty condition and reopen.
- A dashboard can define up to 30 variables, each a filter (field and optional defaults) or a number (with a unit). Test: add a 31st.
- A filter variable with no default selects every value. Test: create one and check widgets are unfiltered.
- A number variable takes the viewer's pick, then the org's number if it follows one, then its own saved value. Test: set all three and check precedence.
- Variable picks change only the current viewer's view, and the link carries them. Test: pick, copy the link, open in another session.
- A link can name variables by readable name, and old names still work after a rename. Test: rename and open an old link.
- A number variable can be pinned into the filter bar as a chip; otherwise it sits under More filters. Test: toggle and check placement.
- A widget line can follow a variable or ignore it, and the widget says when one of its measures ignores it. Test: bind one of two measures.
- Deleting a number variable freezes its widgets at the current value; deleting a filter variable removes its control and those widgets show every value. Test: delete each kind.
- An editor can "View as" another person to see viewer-relative filters as that person; nothing is saved and the editor's own data access still applies. Test: view as a user with less access.
- A viewer who opens a "view as" link gets no change, and the server refuses it too. Test: open one as a non-editor.

## Time

- Named date presets: today, yesterday, last 7/14/30/90 days (today included), this/last week, this/last month, this/last year. Test: resolve each at a fixed "now".
- A relative range is calendar-aligned or rolling, and includes or excludes today. Test: resolve "last 2 weeks, calendar, excluding current".
- Date windows are half-open: a date-only end names that whole day, a date-time end is excluded. Test: query to a date and check rows at 23:59 that day are included.
- Days and buckets are computed in the query time zone, defaulting to the org's zone, then UTC. Test: run one query in two zones.
- Day boundaries that cross a daylight-saving change resolve to a valid instant. Test: resolve a day on a DST-change date.
- A time-of-day window can be set; a start after the end crosses midnight. Test: set 22:00 to 02:00.
- The week start is an org setting; relative ranges, week buckets and empty-bucket filling all use it. Test: switch to Monday and check both move.
- Stepping back by months clamps to the last day of the month. Test: one month back from March 31.
- One query may span at most 400 days. Test: request 401 days.
- A time series can fill empty buckets with each measure's empty value. Test: query a sparse series with fill on.
- A query that hit its row limit does not fill empty buckets. Test: cap the rows and check no zero rows are invented.
- A week or month bucket that starts before the window start is kept as a leading partial bucket. Test: start a window mid-week.
- Comparison can be previous period, previous year, or a custom offset of N days, weeks or months. Test: resolve each mode.
- An offset comparison must have its offset, and an offset is only accepted with an offset comparison. Test: send an offset with "previous period".
- Comparison buckets pair with current buckets by their distance from their own window start; an unmatched bucket gets zero. Test: compare windows that cut weeks differently.
- A previous period with no measurement stays missing, not zero. Test: compare a measure with no prior data.
- A widget can keep its own date range instead of the dashboard's. Test: change the dashboard dates and check the widget does not move.
- A time chart can show a headline total with a trend badge (first half against second half of buckets, last bucket left out, at least four buckets). Test: feed five buckets.
- The headline sums only counts or sums; other aggregations need an explicit aggregate or show no headline. Test: turn on the headline for an average.
- Explore and new dashboards open on the last 30 days. Test: open a new dashboard.
- Time buckets and time parts always plot in time order. Test: plot by weekday.
- A time chart can overlay series from another measure or source, joined on the time axis. Test: add a comparison series.
- A comparison series can count by a different date field than the base line. Test: set the series date.
- There is no fiscal calendar support today. This library adds a fiscal year start month.

## Numbers

- A query takes at most 20 lines and 6 group-by fields, and the server says which limit was hit. Test: send 21 lines.
- A widget can return a totals row; a calculated column's total is recomputed from totals, not summed. Test: total a ratio column.
- A pivot shows row and column totals only for additive aggregations unless turned off. Test: pivot an average.
- A pivot with a formula takes its totals from the server at each level; with none, totals are hidden. Test: omit server totals.
- An empty pivot cell reads as zero for a count but stays blank for an average, median, rate or formula. Test: render a sparse pivot of each kind.
- A chart can cap how many series it draws; the highest-volume series are kept and the rest dropped, not merged into Other. This library merges them into Other instead. Test: cap 3 of 10 categories.
- Charts that would draw too many series to read are held back from the chart-type picker. Test: produce many series.
- A result row limit caps the rows, shown as "Top N". Test: set the limit to 5.
- Results sort high to low by default with nulls last; the sort can be set by measure or group, either direction. Test: sort ascending and check nulls are still last.
- Rows with no value and "Not set" rows sort last in both directions. Test: sort both ways.
- A pivot ranks its category values by their totals, biggest first. Test: check the column order.
- Done (drill-in): A group with no value gets a readable label; drilling into it filters for "is empty". Test: drill an empty bar.
- Explore can hide the "Not set" group, or show only chosen values of a group. Test: toggle "Hide Not set".
- Two raw values that display the same are merged into one bar with their values summed. This library keeps them apart unless the dimension is case-insensitive. Test: seed "en" and "EN".
- Bar-list and donut slices drop exact zeros but keep negatives; all-zero slices are all shown. Test: render all-zero slices.
- With no group, a donut can show one slice per measure. Test: build one with two measures.
- Decimal places can be set from 0 to 4 per widget; by default each measure uses its own. Test: set 1 decimal.
- A comparison badge can show percent change, absolute change, or both; percent-unit measures change in points. Test: compare a rate.
- No change is shown when the previous value is missing or zero. Test: compare against an empty prior window.
- A calculated ratio has no good direction, so its change is shown neutral. Test: check the badge colour.
- On a metric card, a change output becomes a badge beside the current value. Test: save a card with percent-change output.
- A metric card can carry a goal and a good direction, and shows the gap. Test: set goal 4, lower is better.
- Measure names show their aggregation where it matters ("Avg Response Time"); count, sum and percentage keep the bare noun. Test: render an average and a count.
- A formula is arithmetic over measures and numbers, optionally "share of total" or "change vs previous". Test: build "(A + B) ÷ C".
- Formulas are calculated after aggregation, as a ratio of sums, never an average of ratios. Test: compare with hand-computed sums.
- Formula limits: 8 measures, 4 levels of nesting, 2 percentiles, numbers up to 1e12, 5 formulas per widget. Test: exceed each.
- A formula with no meaning is refused with a plain reason (two rates added, division by zero, a summed score). Test: try "rate + rate".
- A filtered count divided by the same count becomes a percent automatically. Test: build "negative ÷ all".
- "Share" is the share of all groups even when only the top rows show; with time plus a group, it is within each bucket. Test: share with limit 3.
- "Change" compares against the previous period of the same length, or the previous bucket when grouped by time. Test: weekly change.
- Saved formulas can be defined per dashboard (up to 50) or per org (up to 200), and a widget line can follow one. Test: edit one and check followers update.
- Deleting a saved formula leaves each widget with a copy of today's maths; a deleted org formula can be restored. Test: delete one.
- A records list shows a row count, and a capped count reads "10,000+ rows". Test: query over 10,000 rows.

## Explore

- Explore reads as a sentence: Measure, Group by, Display, plus Options; empty, it shows a hint. Test: open it empty.
- The whole query is kept in the URL; Back and Forward restore states; Copy link shares without saving. Test: edit and press Back.
- Old links are upgraded to the new form in one history entry. Test: open an old-format link.
- A hand-edited link that asks for more than the source allows is trimmed to the limits. Test: open a link with too many groups.
- When the chosen display cannot draw the current groups, Explore switches to one that can and says why. Test: pick a line chart with no time group.
- Each display has shape rules: a metric card takes no groups; a line chart needs a time group; a heatmap takes exactly two; a pivot two or more. Test: check offered displays per shape.
- A measure line can be renamed. Test: add a measure twice, rename one, check the legend.
- A filter can be put on a single measure line. Test: filter one line and check the other.
- A calculated measure uses the filters of the measures it is built from and has no aggregation picker. Test: open a formula line.
- Aggregations: sum, average, median, p75/p90/p95/p99, count, min, max and percentage, each with a hint. Test: hover p90.
- A measure with one aggregation says so instead of offering choices. Test: open a count-only measure.
- A group with no measure counts the source's rows. Test: add only a group.
- Leaving and returning to the records display restores both the list and the chart state. Test: switch and back.
- Records lists open newest first unless sorted; an unsortable field falls back to newest first. Test: save an invalid sort.
- "Open in Search" shows the records behind the view. Test: click it.
- A long query can be cancelled. Test: stall one and cancel.
- "Save to dashboard" appends the widget to an editable dashboard or a new one, with an Undo. Test: save and undo.
- Saving needs at least one measure. Test: save with none.
- The save dialog shows the dashboard's filters in words and warns when they would empty the widget. Test: pick a dashboard whose filters exclude the rows.
- A dashboard that already holds an identical widget is marked "Already added", and the server refuses a duplicate. Test: save twice.
- On a tabbed dashboard the save dialog asks which tab. Test: save to one.
- Explore opened from a widget saves back in place, keeping its id and position, and can save a copy. Test: open, change, save.
- Saving to a dashboard with a different fixed scope asks whether to apply it to the whole dashboard. Test: save across scopes.
- A dashboard created around one Explore widget keeps the dates and scope, not the widget's filter. Test: create from Explore.
- A source that counts by more than one date offers "Count by date" when every measure reads it. Test: pick a measure that reads none.
- Explore offers starting points. Test: click a preset.

## Editing

- Only owners and editors can open the editor; others see a permission message. Test: open the edit URL as a viewer.
- The canvas is a 12-column grid of rows; each slot holds one widget or a vertical stack. Test: place 2, 3, 4 and 6 widgets in a row.
- Moving a widget never changes any widget's size; widgets slide within their row or whole rows move. Test: drag and check sizes.
- The drop target depends only on the pointer and the layout at drag start, and is previewed exactly. Test: drag to one point twice.
- Dropping into a full row starts a new row and offers equal widths instead. Test: drop into a full row.
- Removing a widget closes the gap. Test: remove a middle widget.
- Widening uses free columns first; the shared edge of two widgets trades columns down to the neighbour's minimum. Test: drag a shared edge.
- Equal widths apply only on request, and the editor says why it cannot. Test: request it on a mixed stack.
- Arrow keys step a widget through slots and rows, reaching every row. Test: press up repeatedly.
- Blocks of rows can be moved above or below another row. Test: move two rows to the end.
- A saved layout with overlaps, bad sizes or missing ids is repaired on load. Test: load an overlapping layout.
- A new widget goes in the first free spot that fits, from the top, or where the author chose. Test: add a narrow one beside a half-empty first row.
- New widgets get default sizes for their chart type. Test: compare a metric card and a line chart.
- A generated dashboard has the gaps closed; a person's layout is kept. Test: create one each way.
- A dashboard is one canvas or tabs; the first tab is the default. Test: reorder tabs and reopen.
- Removing a tab with widgets asks first and moves its widgets; nothing is deleted. Test: remove a full tab.
- Switching back to a single canvas asks first and keeps every widget. Test: switch and count.
- A widget moved to another tab goes below that tab's content. Test: move one.
- New widgets go on the open tab. Test: add on tab 2.
- A tab name keeps exactly what is typed while focused; an empty name becomes "Tab N" on blur. Test: type a name with a space and blur.
- Widgets can be duplicated ("(copy)"), renamed, edited or deleted, with Undo. Test: delete and undo.
- Text blocks have a style and placement; a heading-only block spans the row. Test: add one.
- Edits stay in a local draft until Save; with no changes the button reads "Done"; Cancel discards. Test: edit and cancel.
- Preview shows the unsaved draft as a viewer would see it. Test: edit and preview.
- Leaving with unsaved changes asks first, with Keep editing, Leave, and Save and leave. Test: navigate away while dirty.
- The editor always opens on the saved dashboard, never an earlier unsaved draft. Test: edit, leave, reopen.
- Undo and redo cover each user action; a run of typing is one step. Test: type a title and undo once.
- Each undo step has a name, the changed widget glows, and a notice offers the way back. Test: undo a move.
- A history list shows every step newest first and jumps to any step. Test: click an older step.
- Undo history survives reloads: up to 100 steps per document and 20 documents per browser. Test: edit, reload, undo.
- Undoing back to the saved state clears "Unsaved changes". Test: edit, undo, leave.
- Saving is compare-and-set: a dashboard changed since it was opened is refused with a reload message. Test: save from two tabs.
- If saving fails, the changes are kept locally. Test: make the save fail.
- Edits made during a running save stay marked unsaved. Test: edit during a slow save.
- A new dashboard can be built as a private draft with revisions; publishing needs the latest revision and is safe to repeat. Test: publish with an old revision; publish twice with one request id.
- A private draft shows its status: saving, saved, error, or conflict. Test: edit it in two tabs.
- Restoring a past version saves it as the newest version, so the restore can be undone. Test: restore version 2.
- Org numbers and org formulas are saved one at a time with the version they were read at; a stale save offers "Use theirs / Keep mine". Test: edit in two sessions.
- Duplicating a dashboard copies its content under a new address. Test: duplicate twice.
- Only the creator can delete a dashboard; deleting removes it from its group and deletes its saved views. Test: delete as a non-creator.
- Saving refuses an unreadable chart setting with the field and reason. Test: save a malformed widget.

## Sharing and public links

- Visibility is private, specific people or roles, or the whole organization; named collaborators keep their access. Test: switch to private.
- Grants go to people or roles, with view or edit. Test: grant a role edit.
- Sharing accepts an email: members get access now, new people get an invitation. Test: share to an unknown email.
- People can request access, and the owner approves or declines. Test: request and approve.
- Sharing a group applies to every dashboard in it you own, and reports the ones skipped. Test: share a mixed-owner group.
- "Copy dashboard link" copies the saved dashboard; "Copy link to this view" copies the current filters, dates and variables. Test: change a filter and copy the view link.
- A link holds a view, never a permission. Test: open a view link without access.
- A dashboard opened from a view link is marked; Reset restores filters, dates and variables together. Test: open one and Reset.
- A dashboard you cannot access looks the same as one that does not exist. Test: compare the two responses.
- Turning on the public link creates a token; turning it off and on creates a new one. Test: revoke, re-enable, try the old URL.
- A public link is read-only with no sign-in; its only control is the date window. Test: open one.
- An invalid or revoked public link shows one plain message. Test: open a bad token.
- A public link to a group shows its dashboards as tabs. Test: share a group publicly.
- Public dashboards leave out widgets about individual people and strip identity columns. This library makes this a configurable rule. Test: publish a per-person widget.
- Public links leave out interactive tool widgets and close the gaps. Test: publish one with a tool widget.
- A public query is rebuilt from the stored widget every time; any other query is refused. Test: tamper with a public request.
- Public and shared reads use each variable's saved default. Test: change an org number.
- If a dashboard shows each viewer their own data, the share dialog warns a public link will show none. Test: open sharing on one.
- A public view keeps the owner's theme. Test: set a theme.

## Defaults and templates

- "New dashboard" offers blank, a template or generated creation, then a details step. Test: start from a template.
- A generated dashboard must have at least one widget and an explicit period. Test: create with none.
- A dashboard can be created already shared with the organization. Test: create with org sharing.
- A built-in dashboard can be customized into the org's own copy; asking again returns the same copy. Test: customize twice.
- Customizing never changes who can see an existing copy. Test: make the copy private and customize again.
- A copy of a customized built-in dashboard is an ordinary dashboard. Test: duplicate it.
- A customized built-in dashboard opens on the date range of the page it replaces. Test: compare defaults.
- Dashboards fall back to the org's default theme. Test: set an org theme.
- Each chart type has presentation defaults, and the editor shows the same defaults the chart uses. Test: compare on a new widget.
- Stacking is on by default only for additive aggregations. Test: stack averages.
- The legend shows by default only with several series. Test: compare single and multi-series.
- A widget can refresh itself on a schedule, off by default. Test: turn it on.
- An all-default presentation saves nothing extra. Test: save with defaults.
- Tables can show row numbers and a totals row; Y axes can have a fixed min and max. Test: set the axis max.

## Errors and empty states

- A widget with no rows shows a quiet "No activity in this period". Test: empty the range.
- A dashboard with no widgets says so, and an empty tab says it has no visible widgets. Test: open each.
- An empty dashboard list invites you to create one. Test: open the list with none.
- When the server refuses a widget as invalid, its reason is shown in full; other failures show a generic message. Test: force a server error.
- Several widgets failing for one reason show it once above the dashboard. Test: fail 3 widgets the same way.
- A widget whose stored grouping or filter no longer exists runs without that part. Test: retire a field one widget uses.
- A dashboard with a damaged stored query still appears in the list with a recovery link. Test: corrupt one query.
- Explore errors read "This view couldn't load." with expandable details. Test: break a query.
- A failed load offers Retry; a missing dashboard only offers a way back. Test: try both.
- A missing group says it no longer exists. Test: open a deleted group.
- An unavailable fixed scope shows that no data was loaded, never unscoped data. Test: revoke the scope.
- If the previous window of a change column fails, its cells say why they are empty. Test: fail only the comparison.
- When copying a link fails, the link is shown to copy by hand. Test: deny clipboard access.

## Your own data

- A source can be a query of the host's own instead of a table, and still answers only the viewer's tenant and rows. Test: `laws/sql-source.laws.test.ts`.
- `check` names a source's query that does not run, or that lacks a column the source reads, without reading a row. Test: `packages/cli/test/cli.test.ts`.
- A source's query that is not one SELECT, or that takes parameters, is refused when the model is checked. Test: `laws/sql-source.laws.test.ts`.
- A host can answer every read itself; totals, top N, Other, comparisons and formulas still come out as the oracle's. Test: `laws/custom.laws.test.ts`.
- The host is handed every tenant, row policy and lock filter already bound; leaving one out shows in the conformance kit. Tests: `laws/custom-seam.laws.test.ts`, `test/conformance-kit.test.ts`.
- The records behind a tile come from the host's own records read, in order, page by page. Tests: `laws/custom-records.laws.test.ts`, `test/conformance-kit.test.ts`.
- A host that never answers is cut off at the request's deadline; an answer is cached like any other. Test: `packages/derive-dashboards/test/custom-source.test.ts`.

## Not carried over

Behaviours specific to the product this replaces, which a generic library should not have:

- Moderation fields, widgets and filter options.
- Social-listening sources, channel and platform specifics, and yes-no chips built from model judgment bands.
- Action lifecycle concepts: status-flow charts, short ids, default "responded" filters, system-agent exclusion, agent attribution, timers and service-level bucket bounds.
- Embedded operational tools (work queues, boards, review queues) as widgets.
- The product's built-in dashboards and their reserved addresses.
- Service-level targets exposed as org variables.
- Assistant features: chat data widgets, generated text blocks and snapshots, generated explanations on chart notes.
- The fixed rule that public dashboards strip specific identity columns; this library makes it configurable.
- Manager approval of invitations, and people-specific saved searches.
- Other page kinds (pages, videos, decks) that share the dashboard list.
