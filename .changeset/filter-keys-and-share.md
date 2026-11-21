---
"derive-dashboards": minor
---

Two things in a dashboard's header.

- **The filter bar's keys can be turned off.** F opens the Filter menu and Shift+F removes the last filter, anywhere on the page. A page with keys of its own passes `shortcuts: false`, and the Filter button then shows no key. `<Dashboard>` takes the bar's options as `filterBar` (`<Dashboard filterBar={{ shortcuts: false }} />`), so there is no wrapper to write; a bar of your own in `components.FilterBar` is handed them as props too. The count on that button ("+5") says what it counts, in its title and its name: "5 more filters" (`messages.filterBar.moreFilters`).
- **Share says "Link copied" without moving the header.** It was a line of text between the buttons, which pushed them along as it came and went. It hangs under the Share button now, over the page, and a press goes through it; on a phone it sits at the foot of the screen, inside the page's gutter. Where the clipboard is refused (an iframe without `clipboard-write`, plain http), Share opens a small panel with the link selected in a read-only field, its start in view, a line saying to copy it (`messages.shareCopyByHand`) and Close; Escape, Close, a press outside or focus moving out of it closes it, and a second press of Share closes it too. On a phone its field is 16px, so the browser does not zoom the page as it takes focus, and Close is 44px tall. The note, the panel and the line that says a dashboard cannot be read again take their shadow from `--dd-pop-shadow`, which a filter's popover follows (`--dd-fb-shadow`): `none` gives a flat skin.

Also: a period of one day reads as that day ("Nov 1"), not "Nov 1 to Nov 1"; and in a table, a group that is a number keeps its column's side when a row has none ("No pause months" sits under the numbers, not across from them).
