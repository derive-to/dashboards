---
"derive-dashboards": minor
---

A number tile can show a second figure, and its widget can choose which value is large. `display.secondary` names a query entry shown smaller under the number, beside its label ("5,838" with "30% Save rate" beneath it). `display.value` names the entry shown large; without it the tile keeps its own choice: a calc that is not a change when the query has one, else the first value. Naming the query's one calc as `secondary` leaves the measure large. An entry is named as the widget's query names it, or by the id its column has in an answer; a name that is no measure or calc of the query is refused when a dashboard in code is loaded or an edit sets it.
