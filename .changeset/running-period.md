---
"derive-dashboards": patch
---

A period that is still running is marked so when the range ends after today, or the query has none. Its bar is striped or faint, as it already was for a range that ends today. A range that includes the current unit now ends with the minute being read, so records in that minute count, and a drill on its bar finds them.

A `resolveDocument` may draw a widget as another kind for one viewer, such as one that says it is not for them. A save taken in from a host's copy (`mirror`) can say when it was made, so its history keeps its dates, and `earlier` gives the saves from before the library had the dashboard, read with nothing locked. A page of the history reads no documents. It is told which widgets a read runs (`widgets`), so it need not fill in the rest.

A tile of a host's own kind that is edited where it stands has its title typed in its own heading. A host's own library can add a widget it made whole (`onPlace`), and a host may bring the page a widget is built on (`builder={{ page }}`). `<DashboardEditors>` lets a page drive the editing of a dashboard from above its provider, `apply` takes a function that makes its commands of the document as it is by then, `publish()` publishes a draft that leaves nothing to decide, and `refresh()` reads it again.

`deferTiles` on the provider reads a long dashboard from the top, and `memory` keeps its answers when the host leaves the page. A widget can count its days in a zone of its own (`calendarTimezone`) and draw other queries beside its main one (`compareQueries`). A measure can say its decimals (`places`), and `<AreaTile everySeries>` draws more series than there are colors. A field that keeps a place for every value (`everyValue`) shows each on a heatmap, such as every hour of a day. Where a heatmap's rows do not all fit, those with no value are left out first. Queries drawn together keep every date that any of them has. Tiles with saved heights keep their places too, and the builder's preview shows only the answer to the query on screen, with all its rows.

A tile that reads the last hours or minutes names its times ("Dec 23, 10:20 AM to 11:20 AM"). "Add note" waits in a tile's bottom margin, so a chart has that room. A tile being edited shows Edit and its menu, which has Remove, and leaves CSV to readers.

Every edit counts, however fast: a step taken from a tile, column, row, tab or dashboard menu while an earlier one is still being saved waits its turn, where it was dropped before. Moves and new arrangements are drawn at once. An edit the server refuses says why, where the message was lost when a new widget was the edit. An edit made while a publish is on its way goes to the next draft, a review reads the draft again when it changed since, and a draft with no edit in it opens on the newest version. What Undo takes back of a publish can be redone.

A page with a side panel of its own lends it to the drill, the review, the history and the other panels with one prop, `panelIn`. It replaces `drillIn`. What Undo took back can be redone after a reload, with a `viewerKey`. `onRestore` tells the page that an earlier version is the newest again.
