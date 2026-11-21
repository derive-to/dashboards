---
"derive-dashboards": minor
---

Editors can now add, rename, move and remove tabs in the page. While editing, the tab strip
shows even for one tab, with Add tab after the last one. Double-click a tab's name to rename it,
or open the small menu beside it to rename it, move it left or right, or remove it. Removing
asks first and says how many tiles go with the tab, and the only tab cannot be removed. Every
change is a draft edit, so Undo, Redo and the review list cover it.

The strip's words are in `messages`, for a host that translates its UI: `addTab`, `newTab(n)`, `tabName`, `tabNameEmpty`, `tabOptions(title)`, `renameTab`, `moveTabLeft`, `moveTabRight`, `removeTab`, `removeTabAsk(title, tiles)` and `lastTab`. A tab's name takes at most 500 characters, as the server does.
