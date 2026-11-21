---
"derive-dashboards": minor
---

One filter control can reach the tiles of several sources. A filter narrowed only the tiles whose source had its field, and every other tile said "Not filtered by Plan", even when its own source carried a plan of its own under another name. A control now takes `also`, the same field on other sources: `{ kind: "filter", member: "session.plan", also: ["invoice.plan", "save.plan"], ... }`. A tile is narrowed through the first of `member` and `also` its source can read, and the pick is reported as dropped only where none can be. The control's label, type and listed values are `member`'s.

The names are checked: each must be a field of the model, on a source no other name of the control is on, and of the same kind as `member` (new issue code `CONTROL_FIELD`). A dashboard in code that names a filter field the model does not have now stops the server, as a wrong display option does; before, such a filter silently narrowed nothing.
