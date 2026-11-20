---
"derive-dashboards": patch
---

A Breakdown of the change fills in Other's change on a float line at 1e21 and above, and at the smallest and largest doubles. The server wrote such a float with an exponent and left Other's before, change and size of change empty. A float becomes decimal text in one place now, core's `plainDecimal`, checked against big.js on every double's exponent.
