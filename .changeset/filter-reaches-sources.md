---
"derive-dashboards": minor
---

One filter control can reach the tiles of several sources. A filter narrowed only the tiles whose source had its field, and every other tile said "Not filtered by Plan", even when its own source carried a plan of its own under another name. A control now takes `also`, the same field on other sources: `{ kind: "filter", member: "session.plan", also: ["invoice.plan", "save.plan"], ... }`. A tile is narrowed through the first of `member` and `also` its source can read, and the pick is reported as dropped only where none can be. The control's label, type and listed values are `member`'s.

The names are checked: each must be a field of the model, on a source no other name of the control is on, and hold the same type of value as `member` (a text field read through a join, a bucket and a text expression all hold text), with the new issue code `CONTROL_FIELD` and, for a typo, the field it most likely meant. A measure named as a filter's field is said to be one ("is a measure, and a filter narrows by a dimension"), not called a name the model lacks. A dashboard in code that names a filter field the model does not have now stops the server (`DOCUMENT_INVALID`), as a wrong display option does; before, such a filter silently narrowed nothing. An edit that adds one is refused as `EDIT_REFUSED` with the same issue; a filter edit naming a missing field was refused as `QUERY_REFERENCE` before. With `defineDashboard`, an `also` field holding another type of value than `member` does not compile.

A name the model resolves is now only one it declares: `session.toString`, `session.__proto__` or `constructor.plan` is not a field, a measure or a join of any model, where before a filter control could name one, and `constructor.plan` stopped the server with a raw `TypeError`.

An edit's filter fields are asked of the host's `access.can` together, each once, where they were asked one after another: a save of a dashboard whose filters name many fields no longer waits for every answer in turn. The edit is still refused for the first field named that the editor may not read.
