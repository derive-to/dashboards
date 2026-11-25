---
"derive-dashboards": patch
---

A value axis on its values' own ends no longer names more round numbers than it has room for, and ends on one below zero too.

- Values from 15,001 to 60,001 in a plot with room for two ticks drew four: 20K, 40K, 60K and 80K. Zero is just left out there, so round ends would bring it back, and the fewest round numbers between the values need one more on top to end on a tick. Every other one of them was 40K alone, which was not topped off for want of a second tick to take the step from. It is now 40K and 80K.
- Values all below zero, from −20,000 to −5,001, ended at −5,001 above the last tick (−10K): one step more is zero, which the axis left out. Where the round numbers are too many the axis now keeps the highest of them (−15K, −10K, −5K): its foot is its values' own end, which no tick has to stand on.
