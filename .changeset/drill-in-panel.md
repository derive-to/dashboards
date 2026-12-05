---
"derive-dashboards": minor
---

**A dashboard's drill opens in a panel of the host's own.** `<Dashboard drillIn={element}>` draws the dashboard's drill in that element, flush and full height, in place of its modal. It keeps what a `<DrillPanel>` placed apart lacks: notes on the point, the arrows along the marks beside it, its link, and the mark it opened from lit. Its state is the view's, as before.

The drill and the charts read better:

- A refusal that asking again gets again (a drill the source cannot sort, a request it cannot read) says why, with no Try again that cannot work.
- A drill of the whole tile no longer names the tile twice while its answer is on its way or has failed.
- Records after Breakdown, or any view of another kind, shows the loading state until it comes; the last view no longer stands under the new tab.
- The dashboard's tabs are named by its title for a screen reader.
- A legend names its series by their names alone: "Billing 3 so far" read as part of the name.
- A chart marks one point that stands out, the furthest out, in place of several labels stacked over it.
- "Not drawn here" lists what a chart leaves out, without advice a reader cannot act on.
- A Breakdown the reader did not pick that has no groups while its step has rows (every row unassigned, say) opens on the next field that has some, in place of "Nothing to show here".
- A legend with no room for every series names the largest and counts the rest, in place of the first in order.
- A scatter's trend line is a menu (None, Straight, Smooth), not a word to type. `fitNames` translates it.
