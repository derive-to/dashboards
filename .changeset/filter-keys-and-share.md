---
"derive-dashboards": patch
---

Two things in a dashboard's header.

- **The filter bar's keys can be turned off.** F opens the Filter menu and Shift+F removes the last filter, anywhere on the page. A page with keys of its own passes `shortcuts: false` (wrap the built-in bar: `(props) => <FilterBar {...props} shortcuts={false} />`), and the Filter button then shows no key. The count on that button ("+5") says what it counts, in its title and its name: "5 more filters" (`messages.filterBar.moreFilters`).
- **Share says "Link copied" without moving the header.** It was a line of text between the buttons, which pushed them along as it came and went. It hangs under the Share button now, over the page.

Also: a period of one day reads as that day ("Nov 1"), not "Nov 1 to Nov 1"; and in a table, a group that is a number keeps its column's side when a row has none ("No pause months" sits under the numbers, not across from them).
