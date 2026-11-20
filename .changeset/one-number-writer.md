---
"derive-dashboards": minor
---

One writer of numbers, in core, for the React kit and the plain charts alike. The charts' own writer wrote $0.004 as "$0", −$0.004 as "$0", 0.0049 as "$0" beside 0.0051 as "$0.01", 0.04% as "0%" and ¥0.4 as "¥0.40"; it is gone, and `measure()` writes by the rule the React kit already kept: within a tenth of itself, never zero when it is not, in its currency's own places, with a true minus. So a chart's shares now read as every percent does (67%, 8.0%) and a funnel's tiny share by its figures (0.0003%, not "<0.1%"). A money tick stays short at any size ($15,000T, not "$1.5E16"). A whole amount drops its cents in a cell too ($1,200, $0), as an exact one did. A float in a `decimal` column is read by its written-out digits, so 1e-7 at scale 7 is read, not unread. Laws in core hold every writer in both kits to the rule.
