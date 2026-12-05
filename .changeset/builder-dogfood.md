---
"derive-dashboards": patch
---

**Builder fixes found by dogfooding.** Picking a comparison for one line fills it to its period before (and dropping the comparison drops that fill), so a comparison picked is a comparison drawn. A search in the field picker lists the name typed in full first, then names that start with it. The Data panel counts rows without the total row. A fixed range's days follow the range when it is set from outside (the dashboard's range, an undo) instead of keeping the first days they were given.
