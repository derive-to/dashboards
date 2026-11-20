---
"derive-dashboards": patch
---

Fixes for what a viewer saw wrong on a real dashboard.

- **An hour is written as a date and a time.** An hour's bucket was written as the instant it was sent as, `2026-03-11T12:00:00.000000Z`, in a table, a list and a drill's trend. It is now "Mar 11, 2026, 8:00 AM", in the zone the answer's days are cut in. A renderer's props carry that zone as `timeZone`, and `formatCell(cell, column, props)` writes instants in it too, so a tile and its drill no longer write one time in two zones.
- **A drill into a row of several fields names each field.** Its title was the fields joined on the server, where an empty one read "null": "Discount · HALF_OFF_1M · null". Each field is now a part of the crumb with its own value (`DrillCrumb.parts`), and the page reads "Discount · HALF_OFF_1M · No pause months". A crumb over several fields has `value: null`.
- **The builder's preview draws its chart in the whole card.** The preview's title grew down the card and left the chart a strip at its foot, and a table one row.
- **A viewer is not shown setup advice.** When something in front of the handler answers with a 401 or a 403 (a session that ended), the page says "Your session may have ended. Sign in again, then reload." (`messages.dashboardSignedOut`). The client's `NO_HANDLER` advice, where to mount the handler and which header to expose, goes to the console.
- **A filter's panel stays on the screen and by its chip.** It was placed by the size it is drawn at while it scales in, a little smaller than it is, so it ended past the viewport's edge. Where it does not fit from its chip's left edge it now hangs from the chip's right edge.
- **A drill's large number is a headline.** An amount of a thousand or more is written in whole units, as on the tile it was opened from, with the amount in full a pointer away.
