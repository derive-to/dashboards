---
"derive-dashboards": patch
---

A query provider no longer gets an order that names a calculation, such as a Breakdown's size of change. The library asks for every group, ranks them by the calculation it works out, and keeps the top ones. A dimension's own top values ranked by a calculation are refused on a provider.
