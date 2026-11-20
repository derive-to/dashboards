---
"derive-dashboards": minor
---

A tile's marks are one tab stop. Every table cell and row that opens, a list's rows, and a number tile's large value and its period before were each a stop of their own (32 on one dashboard). Now Tab reaches one mark of a tile and leaves it on the next press; the arrow keys move between its marks (Up and Down by row in a table, Left and Right along it), Home and End go to the first and the last, and Tab comes back to the mark last moved to. A renderer of your own that spreads `drill.props` joins the same model.

`DrillMarkProps` gives `tabIndex: -1` and `data-roving`; the tile's body (`Roving`, exported) makes one mark reachable.
