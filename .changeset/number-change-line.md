---
"derive-dashboards": minor
---

A number tile says how its number moved against the period before as a reader takes it in. It read "+462 from 3,189", in grey. It now reads "↑ 14% from 3,189 in the 13 weeks before": an arrow (and "up" or "down" for a screen reader), the change as a share of where the number was, what it was, and the period's length when that is the period just before the answer's own. A rate's change is in points ("↑ 2.2 pts from 41.8%"), never a percent of a percent. A number tile's rate, and what it was, keep a tenth of a point from ten percent up ("25.2%", where a table's cell reads "25%"): written whole, a tile read "25%" over "down 0.5 pts from 25%". `formatHeadline` writes a rate so too. From nothing, from less than nothing, and where the share is too small to write, the change is said as the amount ("↑ 17 from 0"). The change as an exact amount is the line's `title` and is in the mark's spoken name ("Revenue up 14% (+462) from 3,189").

A rate's change is written to a tenth of a point, and a smaller move to the figures that show it ("↑ 0.01 pts"), never as "0 pts"; its exact change is in points too. Two floats that differ only past their twelfth figure did not move. A value that is no number (NaN, an infinity) gets no arrow: the line says only what the value was. The period is named only when it is the one just before: about as long as the answer's own, and ending where that starts.

The line's words changed: `messages.beforeChange` and `beforeSame` are gone. `changeSeen`, `changeSaid` and `changeNone` are whole sentences, so a language can put what a number moved from before how far; `changeUp`, `changeDown` and `changePoints` are the words inside them. A host that translated `beforeChange` translates those.
