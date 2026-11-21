---
"derive-dashboards": minor
---

A number tile says how its number moved against the period before as a reader takes it in. It read "+462 from 3,189", in grey. It now reads "↑ 14% from 3,189 in the 13 weeks before": an arrow (and "up" or "down" for a screen reader), the change as a share of where the number was, what it was, and the period's length when that is the period just before the answer's own. A rate's change is in points ("↑ 2.2 pts from 42%"), never a percent of a percent. From nothing, from less than nothing, and where the share is under a twentieth of a percent or a hundredfold and more, the change is said as the amount ("↑ 17 from 0"). The change as an exact amount is the line's `title` and is in the mark's spoken name ("Revenue up 14% (+462) from 3,189").

A rate's change is written to a tenth of a point, a smaller move to a hundredth ("↑ 0.01 pts"), and one smaller than that as "↑ less than 0.01 pts", never as "0 pts"; its exact change is in points too, to six figures ("+2.27 pts"). Two floats that differ only past their twelfth figure did not move. A value that is no number (NaN, an infinity) gets no arrow: the line says only what the value was. The period is named only when it is the one just before: it ends where the answer's own starts, and the answer is as many days long as lie between their starts, to the day under four weeks and within a month's three days from there up.

The line's words changed: `messages.beforeChange` and `beforeSame` are gone. `changeSeen`, `changeSaid` and `changeNone` are whole sentences, so a language can put what a number moved from before how far; `changeUp`, `changeDown`, `changePoints` and `changeUnder` are the words inside them. A host that translated `beforeChange` translates those.
