---
"derive-dashboards": patch
---

A chart no longer makes a narrow page scroll sideways. The table a chart keeps for screen readers was hidden by a class on the table itself, and a table takes the width of what it holds whatever width it is told, so on a phone the page grew as wide as the table. The table now sits in a hidden box.
