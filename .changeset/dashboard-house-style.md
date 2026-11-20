---
"derive-dashboards": minor
---

Refine the shared dashboard theme, table and list layout, chart palette and typography, heat cells, and tooltip spacing. The light dashboard canvas now uses #f7f8fa. Set `--dd-bg: var(--background)` to match the host page. Set `--dd-card-shadow` and `--dd-tooltip-radius` to style the cards and tooltips independently.

The built-in drill opens over the dashboard and keeps the originating chart at its original size. The records summary compares one field across rows, with every column available under All fields. Drill panels name the selected measure, label the active group and date range, and show record counts and sort order above a compact list or table. The trend displays its period and value on hover or keyboard focus.

Large record sets page through 100 records at a time in either layout. Choosing Rows on a phone opens Records directly. Hovering a period updates the trend caption without redrawing the columns. For a PostgreSQL comparison ranked by count with a distinct-customer measure, the database can now compute the named groups, Other and the total in a single statement.

The default English drill labels changed from Items to Records, List to Summary, Table to All fields, and See N to View details. A named measure now reads, for example, `59% of the total for “Accepted”`. An unnamed measure uses “of the tile total”. Hosts with label-based tests can update their selectors. Translations can set `drillMetricTotal`, `drillCompareGroup`, `drillGroupedBy`, `drillRecordPages` and `drillTrendWindow` in the provider’s messages.

Opening a drill reuses the server answer that identifies the selected row. The comparison table pins its group names when scrolling. Long trends keep at most 400 periods on screen, with earlier pages available at the same scale.
