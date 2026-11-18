---
"derive-dashboards": patch
---

A person whose access rule applies but reads a list they hold empty (no websites, no teams yet) now gets empty answers (zeros, empty tables) instead of "You don't have access to this data" on every tile. They still read no rows; no rule that applies, a rule that says `"none"`, or a viewer value they do not have at all stays no access.
