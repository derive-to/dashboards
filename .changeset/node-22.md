---
"derive-dashboards": patch
---

Runs on Node 22.18 and later again. 0.2.0 raised the floor to Node 24, but the library uses nothing Node 24 added, and Node 22 is in long-term support until April 2027. CI runs its main checks on Node 22 and Node 24, and the type check uses Node 22's types, so an API only Node 24 has does not compile.
