---
"derive-dashboards": minor
---

A `list` widget: each row an avatar, a title, a subtitle and one number, linked into the host app by `display.href`. Any widget's `display.empty` names its own empty state. `DashboardList` puts the built-in (`default:`) dashboards under "Built in", above the ones made in the app. The optional `vitest` peer accepts 4 as well as 5.

Drill items carry their `link` when the server has `itemLinks`, so a browser client opens them with no copy of the templates.

A number tile shows its query's calc (a share, a rate) when it has one, rather than the first measure the calc divides.

A list's `display` names the widget query's own entries; it maps them to the answer's columns. A line or bar chart's `display.colors` colors a series by its label.
