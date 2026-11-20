---
"derive-dashboards": patch
---

A dashboard says the dates it is showing in its date control. With nothing picked the control read "Each widget's own" and the dates were a line of small print under the tabs; with a preset picked it read "Last 30 days" and no dates at all. It now reads the dates most tiles cover ("Aug 23 to Nov 20"), and beside a preset the dates it came to, in quieter type. The line under the tabs is drawn only on a dashboard with no date control. A bar of your own gets the same text as `FilterBarProps.span`: undefined when the tiles share no dates, null while the answers to another tab or to other dates are on their way.

Once the viewer has picked dates, a tile that reads every date whatever is picked says "All time" (`messages.tileAllTime`) where its dates would be, so a lifetime figure the pick does not move is not taken for a broken one.
