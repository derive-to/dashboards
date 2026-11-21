---
"derive-dashboards": minor
---

**A changed default.** A dashboard whose viewers pick days to come (renewals, bookings, what is planned) passes `filterBar={{ futureDays: true }}` to keep them: `<Dashboard filterBar={{ futureDays: true }} />`.

The date control's calendar no longer lets a viewer pick a day after today. A range that ran into next month drew charts that looked broken, with nothing after today's bar. Days to come are dimmed, the arrow keys stop at today, and "Next month" is off while this month is shown. Today is the dashboard's own, in the zone its days are read in. A dashboard of what is planned passes `futureDays: true` to the filter bar (`(props) => <FilterBar {...props} futureDays />`). The registry's shadcn bar already kept days to come off; it now takes `futureDays` too and reads today in the dashboard's zone (`npx derive-dashboards add filter-bar --overwrite` brings a copy up to date).
