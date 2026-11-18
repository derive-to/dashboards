---
"derive-dashboards": patch
---

A row policy that compares a column with the viewer's values (`viewer: "id"`, `viewer: "attributes.teams"`) works on integer and uuid columns. Viewer values are text, so the policy compares the column's text form, code point for code point, the way a tenant column already does: "7" matches 7, and "07" never does. It used to pass `check` and then fail on the first query with `integer = text`. The oracle follows the same rule.
