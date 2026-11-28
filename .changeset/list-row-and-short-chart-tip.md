---
"derive-dashboards": minor
---

Three fixes to what a pointer or a click finds on a dashboard.

- **A list row that ends in a time opens.** A `list` whose `display.meta` names a group (when a ticket was opened, say) asked the server for a drill into that group, which is not a value, and the drill said "Couldn't load." A row now opens the value at its end: the one `meta` names, or the row's last value where `meta` names a group. No tile can ask for a drill into anything but one of its values.
- **The small chart beside a headline number shows its whole tooltip.** The tooltip was held inside the chart's box, which is 44px tall, so it was squeezed and cut. Where a chart is too short to hold its tooltip, the tooltip now stands over the chart, above it where the window has room and below it where not, drawn over the page so no tile cuts it. A chart with room keeps its tooltip inside its box, as before.
- **A moment in a drill's title reads as a date and time.** A row grouped by a time field read whole (no grain) named its drill with the text the database sent ("2026-11-28 16:08:26-05"). Its breadcrumb is now marked `instant`, and the page writes it in the dashboard's zone ("Nov 28, 2026, 4:08 PM"). A page of your own that reads `path` can do the same. The answers' contract changes with the new field (`dd-contract`): the server and the page are upgraded together, as for any release that changes an answer.
