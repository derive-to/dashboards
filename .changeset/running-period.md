---
"derive-dashboards": patch
---

A period that is still running is marked so when the range ends after today, or the query has none. Its bar is striped or faint, as it already was for a range that ends today. A range that includes the current unit now ends with the minute being read, so records in that minute count, and a drill on its bar finds them.

A `resolveDocument` may draw a widget as another kind for one viewer, such as one that says it is not for them. A save taken in from a host's copy (`mirror`) can say when it was made, so its history keeps its dates. It is told which widgets a read runs (`widgets`), so it need not fill in the rest.

A tile of a host's own kind that is edited where it stands has its title typed in its own heading. A host's own library can add a widget it made whole (`onPlace`), and a host may bring the page a widget is built on (`builder={{ page }}`). `<DashboardEditors>` lets a page drive the editing of a dashboard from above its provider, `change(to)` saves a whole new document as the edits between, `publish()` publishes a draft that leaves nothing to decide, and `refresh()` reads it again.

`deferTiles` on the provider reads a long dashboard from the top, and `memory` keeps its answers when the host leaves the page. A widget can count its days in a zone of its own (`calendarTimezone`) and draw other queries beside its main one (`compareQueries`). A measure can say its decimals (`places`), and `<AreaTile everySeries>` draws more series than there are colors. A heatmap of hours by weekdays shows every hour. Tiles with saved heights keep their places too, and the builder's preview shows only the answer to the query on screen, with all its rows.

A tile that reads the last hours or minutes names its times ("Dec 23, 10:20 AM to 11:20 AM"). "Add note" waits in a tile's bottom margin, so a chart has that room. A tile being edited shows Edit and its menu, which has Remove, and leaves CSV to readers.

Every edit counts, however fast: a step taken from a tile, column, row, tab or dashboard menu while an earlier one is still being saved waits its turn, where it was dropped before. Moves and new arrangements are drawn at once.
