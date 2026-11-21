# Choosing the dashboards

## Start from the customer's questions

For each table on the shortlist, write the two or three questions a customer of this product
asks about it, in their words. Each question becomes a tile; a dashboard is one table's
questions, or one job's ("How is my team doing this month?").

| Product | Questions worth a tile |
| --- | --- |
| Scheduling (cal.com) | Bookings per week · busiest event types · no-show and cancellation rate · who on the team takes the most |
| Web analytics (Umami) | Visitors and page views per day · top pages · top referrers · by country or device |
| API client (Hoppscotch) | Requests run per week per team · most used collections · who on the team is active |
| SaaS with teams | Sign-ups and active members per week · activity by member · plan usage against its limit |

A tile nobody would act on (counts of settings, ids, internal states) does not go in.

## In the app's words

When the app is translated, dashboard titles, tile titles, measure and dimension labels go
through the app's own translations, in every language it ships, like its other pages. The
library serves one document per built-in dashboard, so build the documents per language (one
set per locale the app ships, chosen by the viewer's locale) or pass translated titles to the
page; say in the PR which you did.

Values must read the way the app shows them. When a column holds codes (`SIGN_IN`,
`INVITE_TEAM_MEMBER`) and the app's UI maps them to words ("Signed in", "Invited a teammate"),
give the source its own `sql` with a `CASE` that maps each code to the same words, taken from
the app's label table or component, and make the dimension read that column. Measures get a
`label` in the product's words too.

## Tile kinds

- `number`: one figure, compared with the period before (`compare: "previous_period"`). The
  top row of a dashboard, three or four of them.
- `line`: a measure over time (`grain: "week"`, `fill: "zero"`), the trend under the numbers.
- `bar`: a measure by a field with a handful of values (`limit: 10`, `other: true`).
- `table`: the top rows of something ("documents by team"), with `order`, `limit` and `total`.

`line` and `bar` draw with `derive-dashboards/recharts` (`RECHARTS_RENDERERS`); `number` and
`table` are built in. Layout is a 12-column grid: numbers `w: 3, h: 2`, trend `w: 8, h: 4`
beside a bar `w: 4, h: 4`, tables full width.

## Controls

A date range control on every dashboard with a time, and a filter control for each field
people will want to narrow by (status, team, event type). `values: "lookup"` lists the
values a viewer can see. A filter control narrows the tiles whose source can read its `member`
(itself or through a join). Where the dashboard's tiles read several sources that each carry
the field, name the others in `also`, one field a source:
`{ kind: "filter", member: "session.plan", also: ["invoice.plan", "save.plan"], … }`. Each
must hold the same type of value as `member`; a wrong name stops the server at start with
`CONTROL_FIELD` and the place. A tile whose source reads none of them says "Not filtered by
Plan", so leave a filter off a dashboard where most tiles would say that.

## The document

Write each as a code dashboard (`{ key, document }`); `examples/acme` in the library repo
(`src/dashboards.ts`) is a complete one with every tile kind and control. Pass the list to
`deriveDashboards({ dashboards })` and open one as `default:<key>`. People can then customize
their copy in the app.

## The page

The dashboard is the page: the app's own page container, under its own header.

- Two to five dashboards: tabs in the page header, built with the app's own tab or segmented
  control (copy one from a neighbouring page), each opening `default:<key>`. "New dashboard",
  for those who may make one, is a button at the end of that row, and the dashboards a person
  saves become tabs after the built-ins (from `DashboardList`), until there are too many for
  one row.
- More than that, or people making their own: a list page in the app's own list style (the
  way it lists projects or websites), each row opening the dashboard on a page of its own.
  `DashboardList` gives the data and actions; lay it out as that list, not as a column beside
  the dashboard.
- Never a second sidebar or a column of dashboard names next to the app's navigation, and no
  dropdown at the top to switch dashboards.

## Check the numbers

Run every tile as a real person of each customer and read the answers. A tile that is always
zero, always one bar, or slow, gets rethought: a different measure, a different grain, or out.
