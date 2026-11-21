---
"derive-dashboards": patch
---

Bars by category drawn by the Recharts kit (`RECHARTS_RENDERERS`) are as tall as their rows ask while a dashboard is read, as the charts kit's ranked bars are: 34px a row, with room for the value axis, up to `--dd-fit-most` (560px). A split's legend is drawn under the picture and adds its own lines to the tile's height, however many its names wrap to, so it never takes the rows' room. Before, they kept the rows their tile was given, so three bars stretched to fill a tall tile and thirty were squeezed into a short one. Past the most a tile grows, the rows are drawn thinner and every name is still written, so a chart of many more rows than about fifteen is hard to read; give it fewer rows (a top N with Other). Bars over time keep the rows their tile was given, and while a dashboard is edited every tile is still the box it was given.
