---
"derive-dashboards": patch
---

The English widget builder labels its time grouping “Group dates by” and the ungrouped option “Whole period”. The chart picker and accessible table captions use “Heatmap” and “Small multiples”.

Hosts that translate the builder can continue to override `breakdown`, `allTime`, `kinds.heatmap`, `kinds.multiples`, `chartTable`, and `removedCalcs` through the provider’s `messages`. Update label-based selectors and snapshots that use the old English text.
