---
"derive-dashboards": minor
---

Editors can now add, rename, move and remove tabs in the page. While editing, the tab strip
shows even for one tab, with Add tab after the last one. Double-click a tab's name to rename it,
or open the small menu beside it to rename it, move it left or right, or remove it. Removing
asks first and says how many tiles go with the tab, and the only tab cannot be removed. Every
change is a draft edit, so Undo, Redo and the review list cover it. A name another tab already has is refused as an empty one is, the selected tab is the strip's one Tab stop with the arrow keys, Home and End moving between tabs, and screen readers hear the question before a tab is removed.

The strip's words are in `messages`, for a host that translates its UI: `addTab`, `newTab(n)`, `tabName`, `tabNameEmpty`, `tabNameTaken(title)`, `tabOptions(title)`, `renameTab`, `moveTabLeft`, `moveTabRight`, `removeTab`, `removeTabAsk(title, tiles)` and `lastTab`. A tab's name takes at most 500 characters, as the server does. The editor's strip is loaded when editing starts, so a reader's page does not download it.
