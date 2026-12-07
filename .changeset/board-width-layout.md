---
"derive-dashboards": patch
---

A dashboard lays its tiles out by its own width, not the screen's. A board that a host squeezes on a wide screen (a chat rail and a side panel beside it) now puts its tiles one to a row, as a phone does, instead of cutting a row of four numbers to slivers. Pinned bars and sheets still follow the screen.

New theme variables: `--dd-table-font` (14px), a table's text size, and `--dd-table-compact-pad-x` and `--dd-table-compact-pad-y` (8px, 4px), a compact table's cell padding, which was fixed before. A host whose own tables are denser or looser sets them.
