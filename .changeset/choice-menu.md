---
"derive-dashboards": minor
---

**Every single choice opens the kit's own menu.** The builder's grain, comparison, units, sort and display entries, and a drill's "More" fields, were native selects that each platform drew its own way. They are now one `ChoiceMenu`: a button that reads the chosen value and opens the same menu as a filter's operator, in the host's theme. Arrow keys move, a letter jumps to the next match, Enter picks, and Escape gives focus back. No prop, message or stored value changes. Host tests and style overrides that reached for the old elements must follow: each `select.dd-control` is now a `button.dd-control` with `aria-haspopup="menu"` whose choices are `[role="menuitemradio"]` items carrying `data-value`, and `.dd-drill-more select` is now `.dd-drill-more-button`.
