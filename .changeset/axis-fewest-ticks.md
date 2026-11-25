---
"derive-dashboards": patch
---

A value axis on its values' own ends now ends on a tick below zero too.

Values all below zero, from −20,000 to −5,001, in a plot with room for two ticks ended at −5,001 above the last tick (−10K): one step more is zero, which the axis left out, and every other tick topped off reaches zero as well. Where the round numbers are too many the axis now keeps the highest of them (−15K, −10K, −5K): its foot is its values' own end, which no tick has to stand on.

The case this was found beside (15,001 to 60,001 drew four ticks where three had room) is already fixed by trying every other tick after the top is added; it is pinned here as a test.
