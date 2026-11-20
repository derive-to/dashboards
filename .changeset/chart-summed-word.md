---
"derive-dashboards": patch
---

`messages.chartSummed` translates the note under a bar chart whose bars each add up a split ("Each bar adds up low, high and Other"). The chart library no longer ships `d3-scale`: its scales are its own number-only ones.

`BUILTIN_RENDERERS` (number, table, list) is exported from `derive-dashboards/react`, and every renderer map the library ships is typed by its widget kinds (`LIBRARY_WIDGET_KINDS`).
