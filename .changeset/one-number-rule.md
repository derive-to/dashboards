---
"derive-dashboards": minor
---

Every number the React kit writes goes through one place, with one rounding rule and one sign. A number keeps its column's places only while rounding to them moves it by no more than a tenth of itself; a smaller one keeps its first two figures. 0.0049 and 0.0051 read "0.0049" and "0.0051", where 0.0051 read "0.01", nearly twice itself, and a heatmap's cells, tooltip, live text and table now write 0.006 alike. A percent under 0.5% keeps its first two figures (0.06%, where it read 0.1%), and the share in a drill panel's header is written as any percent is.

Every negative is written with a true minus (U+2212) in tables, chart labels, axes, tooltips and live text, as the headline already was, so a dashboard writes one sign. An exponent's minus is a true minus too (5.6E−17).
