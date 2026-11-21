---
"derive-dashboards": patch
---

A dashboard whose tiles mostly read every date says "All time", once, where it says its dates. A tab of lifetime figures read "Period: Each widget's own", which says nothing of what is shown. The date control (or the line under the tabs, with no control) now says "All time" when more than half of the tiles that read data cover no range; the tiles that do cover dates of their own still say them under their titles. "Each widget's own" is left for a dashboard whose tiles share nothing. A filter bar of your own is handed the same words as `FilterBarProps.span`: it may now be "All time" (`messages.tileAllTime`) where it was a range of dates or nothing, so show it as text.
