---
"derive-dashboards": minor
---

The top of a dashboard says what a reader needs and no more.

- The date control names dates that are counted back from now, before the dates: "Previous 13 weeks", then "Aug 17 to Nov 15". It said the dates alone, so a reader could not tell whether they move with today. Dates need no name before them, so the control's own ("Period") is said to a screen reader only, and a small arrow after the dates says they open a calendar.
- The Filter button says "Filter". It read "+ Filter +5 F": how many filters wait in its menu, and the key that opens it, are now in its name for a screen reader and its title for a pointer.
- "Your view · Reset" is "Reset". Its title says whose the picks are ("Only you see these filters"); "From a link" is still written beside it while the picks are a link's.
- The choice that leaves every widget its own dates is called "Dashboard default" (it was "Each widget's own").

For a bar of your own: `FilterBarProps.period` is the dashboard's dates in words when they are counted back from now, beside `span`. `messages.filterBar.yourView` and `widgetDates` have new English.
