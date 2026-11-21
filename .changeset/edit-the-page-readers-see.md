---
"derive-dashboards": minor
---

A dashboard that is being edited is drawn as the page a reader gets. Pressing Edit used to turn the ruled sheet into dashed cards on rows of one height: a number's tile grew, a table lost its last rows and its total behind a scroll of its own, a list was cut mid-row and a chart was shorter, so an editor arranged a page nobody would read.

- It is the same sheet while editing (or the same cards, with `tiles="cards"`), and every tile is the height a reader sees it at. Nothing on the page moves when Edit is pressed but the edit bar coming in over it.
- A tile's grip sits in its own margin, so its title does not move, and its Edit and Remove float over the end of its header on hover or focus, as Rows and CSV do when it is read, so a header is as tall edited as read.
- A drag is measured against the rows as they are drawn, whatever their heights: a tile lands on the row its top is nearest, and a dragged corner ends it on the row whose end it is nearest. While a drag lasts the rows keep the heights they had when it began, so the tiles that make room move no row under the pointer.
- On a sheet, a mark (New, Edited), a review's highlight, a tile just saved and a tile being dragged are drawn just inside the tile's edge, where a card shows them on its border.
- A removed tile's place is as tall as the row it is in. It was drawn two grid rows tall, so removing a number made its row jump.

For a renderer of your own: `TileRendererProps.fit` is true while a dashboard is edited too. A theme of your own that styled `.dd-dashboard[data-editing="false"]` to reach the sheet or a row's height now finds those rules on `.dd-dashboard` alone.

Known gap: a place the saved layout leaves empty (beside a tile made narrower, or where one was removed) is bare sheet while editing, and a reader sees the tiles beside it widened into it.
