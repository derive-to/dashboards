---
"derive-dashboards": minor
---

Ids show as the names people know them by, and the drill panel says what it is a share of.

- `shownAs` names a dimension by one a many-to-one join away: `shownAs: "planDetails.name"` shows a plan id as its plan's name, kept in a table of its own. Answers, a filter's value list, a drill's path and its Records name the value; the names are read under the viewer's tenant on both sides of the join, and a query that does not show them never reads the other table. A join that does not exist or reaches many rows is refused with `SHOWN_AS_UNKNOWN`.
- Records name a field shown as another, as the tile does: an item column carries `labels` for the values on its page.
- A filter's values are written as stored. They were capitalised, so an id read `Price_1Q3…`.
- A first step's share writes out the chart's total: "45% of this chart's total of 3,221", not "45% of the total for “Times picked”". A host's own words take `drillShareOfChart(percent, total)`.
- A Breakdown of the change is a table: each group's value now, before and its change, under the two periods' dates, with a total row. It was a bar per group with "129, was 3, +126" beside it.
- The drill panel shows the chart title above the selected group's breadcrumb. Long labels wrap, and the whole-chart view shows the title alone.
- A change of one point is "1 pt".
- `--dd-primary` and `--dd-on-primary` colour the one action a view asks for (Review and publish, Add widget, Apply). They default to the ink and the tile surface, so a host that set `--dd-bg` to `transparent` no longer gets a primary button with no visible text.
