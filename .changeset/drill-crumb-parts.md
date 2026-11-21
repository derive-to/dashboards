---
"derive-dashboards": minor
---

A drill crumb over a row of several fields changed shape. It was one text, the fields' values joined on the server ("Discount · HALF_OFF_1M · null"), in `value`. It is now `value: null` with one crumb a field in `parts`, each with its own label and value, one level deep; its `label` joins the fields' labels ("Offer type · Coupon"). The built-in drill panel reads the parts. A breadcrumb of your own over `useDrill().path` that wrote `value` writes "null" for such a step until it reads `parts` where there are any.
