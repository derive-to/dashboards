---
"derive-dashboards": patch
---

Sealing a cursor, a drill or an answer writes its bytes as base64 a piece at a time instead of one string per byte: about 12 times faster per megabyte, and the same text, checked against Node's own `base64url` at every size.
