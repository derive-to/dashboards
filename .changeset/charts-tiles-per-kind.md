---
"derive-dashboards": patch
---

Each chart tile now brings only its own kind of chart into a browser bundle. `LineTile` alone was the size of all six tiles (65 kB gzipped, funnel, heatmap and small multiples included); it is now 44.5 kB, and `HeatmapTile` 28.7 kB. Import the tiles you use by name (`renderers={{ line: LineTile }}`) to bundle only those; `CHARTS_RENDERERS` still brings all six.
