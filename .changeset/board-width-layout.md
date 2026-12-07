---
"derive-dashboards": patch
---

A dashboard lays its tiles out by its own width, not the screen's. A board that a host squeezes on a wide screen (a chat rail and a side panel beside it) now puts its tiles one to a row, as a phone does, instead of cutting a row of four numbers to slivers. Pinned bars and sheets still follow the screen.

New theme variable `--dd-table-font` (14px): a table's text size, for a host whose own tables are set smaller.
