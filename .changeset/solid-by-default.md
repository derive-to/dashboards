---
"derive-dashboards": minor
---

Dashboards look right by default, however they were saved.

- **Layout:** a viewer never sees a hole, an overlap or a squashed tile. Each kind of tile has a smallest size it reads at, and the editor's resize stops there too. Rows close their gaps and share any spare columns, and a tile beside a taller one matches its height. The saved layout is untouched (`viewLayout` in core).
- **Axes:** every value axis steps in round numbers from 0 (0, 50, 100, 150), counts in whole numbers, and reaches a stacked bar's total.
- **Bars by category lie down,** so every name is shown. Bars over time stand up.
- **The time bucket still running is marked "so far":** shaded on a line, faint on a bar, and named in the tooltip. It no longer reads as a fall.
- **The date range most tiles share is shown once,** under the filters. A tile shows its own range only when it differs.
- **The dashboard list opens again:** Copy link no longer covers its row. Rows are links, so Cmd-click opens a new tab, and each shows its description. The list response carries `description`.
- Larger headline numbers. The Draft label beside a long name is never cut off.
