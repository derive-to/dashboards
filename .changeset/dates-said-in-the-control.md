---
"derive-dashboards": patch
---

A dashboard says the dates it is showing in its date control. With nothing picked the control read "Each widget's own" and the dates were a line of small print under the tabs; with a preset picked it read "Last 30 days" and no dates at all. It now reads the dates most tiles cover ("Aug 23 to Nov 20"; "showing Aug 23 to Nov 20" to a screen reader, so they are not taken for a pick), and beside a preset the dates it came to, in quieter type: on a wide screen, and on a phone in the filter row (where the date control is now always the first pill, set or not) and in the sheet. While tiles are still answering a pick of other dates, it says it is waiting where the dates will be ("…", and "loading dates" to a screen reader, `messages.filterBar.datesLoading`), and says dates only once most of the tiles have answered alike: the first tile to answer does not speak for the dashboard. The line under the tabs is drawn only where the bar does not say the dates.

"Most tiles" is now more than half of the tiles that read their data, those that read every date among them: one tile's dates are the dashboard's on a dashboard of one tile (it took two), and two tiles of five no longer speak for a dashboard whose other three read every date.

A bar of your own gets the same text as `FilterBarProps.span`: undefined when the tiles share no dates, null while the answers to another tab or to other dates are on their way. A bar that says it calls `useSaysDates()`, as the built-in bar and the shadcn copy do (so a bar that wraps the built-in one need do nothing); one that does not keeps the line under the tabs, so an older copy of the shadcn bar loses nothing. Run `add filter-bar --overwrite` to get the copy that says the dates.

A tile that reads every date whatever is picked says "All time" (`messages.tileAllTime`) where its dates would be, wherever the dashboard says dates of its own or the viewer has picked some, so a lifetime figure is not taken to cover those dates or to be broken. A tile the viewer may not see says nothing of dates.
