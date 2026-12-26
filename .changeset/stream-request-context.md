---
"derive-dashboards": patch
---

A streamed answer (`/dashboards/open`, `/dashboards/tiles`) is read in the context of its own request. A host that keeps who is signed in, or a database session, in Node's `AsyncLocalStorage` has it for every tile, where tiles that started after the answer did were refused or failed.

`useDashboard(id, events, editable, onClosed)` takes what it took before 0.54.0 again, which asked for an object in place of the last two.
