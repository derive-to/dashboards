---
"derive-dashboards": patch
---

Charts build faster and ship smaller. A chart writes the values at its hover stops only when a tooltip, the keyboard or the table reads them, so a line of 50 series over 10,000 days builds in about half the time (349 to 166 ms) and a 200 by 500 heatmap in 43 to 24 ms. A histogram sorts its values once and counts each bin from that one copy (1,000,000 values: 542 to 185 ms). The "highest" in every summary is found in one pass. The value axis no longer pulls d3-color and d3-interpolate into the browser: a line chart alone goes from 27.3 to 17.8 kB gzipped, a histogram from 19.5 to 9.4 kB. Every picture, stop and summary is unchanged.
