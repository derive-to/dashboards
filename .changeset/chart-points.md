---
"derive-dashboards": minor
---

Small additions to `derive-dashboards/react`, for a renderer of your own:

- `pointText(answer, drawn, { point, series }, format)` gives the answer's own cell behind a point of a series, written as its column writes it. A tooltip that reads it shows an exact amount with every digit, where a number re-formatted from the chart's value can lose some. `pointCell(answer, drawn, { point, series })` gives the cell itself.
- `exactDigits(cell)` gives a cell's digits when they are exact ("12.50"), to add cells up without a float.
- `toSeries(answer).xAt(point)` is a point's raw x cell, and `.isOther(point)` says whether a point stands for the values a limit folded together, so a renderer can draw it grey and last.
- `formatInstantAt(text, grain, locale, timeZone)` names the bucket an instant starts, at its grain, in a zone.

The built-in chart table now reads `pointText`. What it shows is unchanged.
