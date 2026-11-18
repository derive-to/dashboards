---
"derive-dashboards": patch
---

Ship `derive-dashboards/react/theme-unlayered.css`: the same theme outside its cascade layer, for apps whose reset is unlayered (Tailwind 3's preflight, bare `button {}` rules), which otherwise strips the filter bar's padding and borders.
