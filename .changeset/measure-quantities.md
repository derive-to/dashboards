---
"derive-dashboards": minor
---

**The statistics of one thing are one row in the measure picker.** A model with several statistics of one column (an Average, a Median and a P90 of "First response time") listed each as its own row, so a large model listed hundreds. A measure can now say what it is a statistic of: `quantity: { label: "First response time", statistic: "Median" }`. The builder lists that quantity once, by its `label`, and the row adds its first statistic. A search that names a statistic ("median first response") shows and adds that one. On the measure, a menu beside its name changes the statistic in place, and its name, filter and format stay. A quantity with one statistic is listed as that measure. `/meta` lists `quantity` on the measures that have one. This is additive: an older client ignores it, so the contract is unchanged. A model without `quantity` is listed as before.
