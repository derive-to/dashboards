---
"derive-dashboards": patch
---

- A column that averages days too small for a float (0, 0 and −5e−324) stands on the side of zero its average is on.
- A value axis with room for only its fewest round numbers ends on its top tick: 28,001 to 34,001 reads 30K to 36K, not 30K to 34K with 34,001 above the last line.
