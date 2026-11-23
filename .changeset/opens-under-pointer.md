---
"derive-dashboards": patch
---

What opens says so under the pointer.

A headline number, the line under it ("↑ 16% from 4,236 in the 13 weeks before") and the value of a table cell are underlined under the pointer, as a link is, in their own ink. They opened what is behind them already, but only the pointer's shape said so: a headline number looked the same hovered as not. In a table it is the value under the pointer that is underlined, since each value of a row opens its own rows; its bar, its small chart and how it moved are not. A chart says it in its tooltip ("Open details"), as before.

For a theme of your own: a table cell's plain number is now always in a `.dd-table-value` element (it was only in the card layout), so a rule on `.dd-table-value` reaches the wide table too.
