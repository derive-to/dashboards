---
"derive-dashboards": minor
---

**Host CSS migration.** Change the dashboard root selector from `.dd-dashboard[data-drill="true"]` to `.dd-dashboard[data-drill-open="true"]`. Interactive marks keep `data-drill`. Titles, tile backgrounds and plain record rows now use the default cursor.

**Rows and comparisons.** Rows opens matching records for conditional count ratios and the explanation for a formula. Formula parts stay together when they wrap. Permanent refusals explain why the drill cannot open. Comparison breakdowns let readers rank by the current value or the size of the change. Table notes explain the comparison period, scale, benchmark and incomplete group count. Changes use the currency’s minor units or up to two decimal places for percentage points.

**Filters and charts.** Lookup filters reuse successful searches for three minutes within a viewer’s provider and accept narrower searches while loading. Weekly tooltips identify their week. Looms wrap long names and keep receiver colors across filters. Bars read against a level show the value beside its difference. Scatter fits describe the relationship in words, and pressing a line’s end label opens that series across the period.
