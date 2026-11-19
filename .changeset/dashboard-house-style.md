---
"derive-dashboards": minor
---

Refine the shared dashboard theme, table and list layout, chart palette and typography, heat cells, and tooltip spacing. The light dashboard canvas now uses #f7f8fa. Set `--dd-bg: var(--background)` to match the host page. Set `--dd-card-shadow` and `--dd-tooltip-radius` to style the cards and tooltips independently.

The built-in drill opens over the dashboard and keeps the originating chart at its original size. The records summary compares one field across rows, with every column available under All fields. Drill panels name the selected measure, label the active group and date range, and show record counts and sort order above a compact list or table. The trend displays its period and value on hover or keyboard focus.
