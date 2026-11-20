---
"derive-dashboards": patch
---

Sealing a cursor, a drill or an answer writes its base64 directly instead of one string per byte through `btoa`: 35 times faster for a 4 KB answer, 12 times for a megabyte, and the same text, checked against Node's own `base64url` at every size.
