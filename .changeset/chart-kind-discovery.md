---
"derive-dashboards": minor
---

Expose the paired dashboard UI's renderer kind IDs in the schema endpoint when the host supplies them.

Recover interrupted Create, Copy, Restore, and draft saves with their original request or command IDs.
Guard draft writes with the generation as well as the revision. Older clients and servers
keep the revision-only behavior.
