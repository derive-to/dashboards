---
"derive-dashboards": minor
---

A number tile says how its number moved against the period before as a reader takes it in. It read "+462 from 3,189", in grey. It now reads "↑ 14% from 3,189 in the 13 weeks before": an arrow (and "up" or "down" for a screen reader), the change as a share of where the number was, what it was, and the period's length when that is the period just before the answer's own. A rate's change is in points ("↑ 2.2 pts from 42%"), never a percent of a percent. From nothing, from less than nothing, and where the share is too small to write, the change is said as the amount ("↑ 17 from 0"). The change as an exact amount is the line's `title` and is in the mark's spoken name ("Revenue up 14% (+462) from 3,189").

The line's words changed: `messages.beforeChange` is gone, and `changeUp`, `changeDown`, `changePoints`, `beforeFrom` and `beforeWhen` are new (`beforeSame` is as it was). A host that translated `beforeChange` translates those.
