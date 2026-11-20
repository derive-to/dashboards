---
"derive-dashboards": patch
---

Charts draw no more than their pixels can show, whatever they are given. One mark budget holds every kind to at most 32 points along its paths and 16 shapes a pixel column: crowded lines, bands and panels are thinned in wider columns, stacked columns hold more buckets, a heatmap draws as many rows as its cells allow, and scatter dots that fall on one spot are drawn as one, as dark as their pile. The table, keys and tooltips still reach every value. A stacked area of 50 series by 10,000 days was 5.3 MB of SVG and is now 172 KB; 50 stacked column series drew 20,847 rects and now draw 9,647. Area and column charts stack their series once, in one pass of plain numbers, so columns at that size build in about a quarter of the time. Path numbers are written to a tenth of a pixel, which cuts about a quarter of every path's bytes.
