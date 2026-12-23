---
"derive-dashboards": patch
---

A period that is still running is marked so when the range ends after today, or the query has none. Its bar is striped or faint, as it already was for a range that ends today. A range that includes the current unit now ends with the minute being read, so records in that minute count, and a drill on its bar finds them.

A `resolveDocument` may draw a widget as another kind for one viewer, such as one that says it is not for them. A save taken in from a host's copy (`mirror`) can say when it was made, so its history keeps its dates. It is told which widgets a read runs (`widgets`), so it need not fill in the rest.

A tile of a host's own kind that is edited where it stands has its title typed in its own heading. A host's own library can add a widget it made whole (`onPlace`), and a host may bring the page a widget is built on (`builder={{ page }}`). `<DashboardEditors>` lets a page drive the editing of a dashboard from above its provider, `change(to)` saves a whole new document as the edits between, `publish()` publishes a draft that leaves nothing to decide, and `refresh()` reads it again.
