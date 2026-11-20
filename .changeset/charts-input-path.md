---
"derive-dashboards": patch
---

A `ChartInputError` names the exact input to fix. A database string passed to a chart used to be refused with `field: "value"` wherever it was; the field is now the path as you passed it: `series[1].values[0]`, `rows[3].value`, `steps[2].value`, `points[4].y`, `values[1][3]`. The charts-react README no longer says the chart functions have no typed error.
