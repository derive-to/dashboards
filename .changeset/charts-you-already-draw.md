---
"derive-dashboards": minor
---

Changes to charts and tiles you already draw, for a host upgrading: what changes on screen, in the words, or in what is refused.

- Scatter dot sizes: a sized dot's area is now in proportion to its size from zero up to the largest size. Before, the least radius was added to every dot, and sizes past the 95th percentile were drawn as large as it. One very large size now draws the rest smaller, and a price ladder ($49, $199, $999) keeps its steps.
- Scatter sizes below zero: such a point is now drawn hollow, as a point with no size is. It was drawn at the least radius. Its tooltip says "below zero" beside the size.
- Scatter summary: points drawn hollow are said apart from points with no value ("Drawn hollow, no Tickets: 2 points"; "Drawn hollow, Tickets below zero: Acme, −5"). It said "No value: 2 points with no size".
- Value axes with room for few steps keep to that room where an axis ending on a tick fits: 15,001 and 60,001 with room for two steps read 40,000 and 80,000. Four ticks were drawn.
- Tiny shares: a share above zero and under a hundredth of a percent reads "<0.01%" in a funnel and a histogram. It was written by its first figures ("0.0003%") or with a power of ten.
- Near-whole shares: a share under the whole is never written as the whole. It reads "99.6%", or ">99.99%" within a hundredth of a percent of it. A funnel's rate a hair under 100% reads so, with its arrow, where it read "100% continue". A stat's change does too: "Down 99.96%", where it said "Down 100%".
- A line, area, column, small-multiples or stat chart's table, or a histogram's values, changed in place and drawn again is read again. It was drawn as it was when first drawn (a histogram said "7 values" over the bins of the first 4).
- Time-chart summaries end their series' courses "…; and 3 more". They said "…; 3 more series".
- The "Not shown" line sets each name apart in Unicode isolates (U+2068 to U+2069), so a name read right to left keeps the count after it. A snapshot of the scene's text or the SVG changes; the picture does not.
- With no room for even one name, the "Not shown" line says how many it left out ("14 not drawn", the new optional word `notDrawn`). It cut the first name short ("Not sh…"); it still does in a width too narrow for the count.
- The muted line a chart that draws nothing writes where it would be ("Too small to draw", "No rows") is whole or not drawn. It was cut ("Too sm…").
- A hollow dot (a period still running at a line's end, a dumbbell's earlier value, a scatter point with no size, a ring in a legend) is drawn inside the edge of a full dot of its radius, with a thinner stroke on a small dot so it keeps its hole. Its stroke lay outside that edge, so a ring looked larger than a full dot.
- Heat grids with a `slot` past the first shade their deepest cells as deep as their colour still carries the numbers, and as their negative colour does too where a cell is below zero. Every place but the first stopped at the lightest of the six.
- Now refused with a `ChartInputError` at their path: a row's or a step's `text` that is not text (a bar, dumbbell, funnel, waterfall or grid chart), a scatter point's `group` that is not text, and a measure's `exact` that is not a function.
- `<Chart noPlot>` shows over a picture that draws nothing past its header, under the chart's title too. It showed only over a picture with no marks at all.
- With no `noValue` given, `<Chart>`'s live region says a value a stop lacks as "no value" (`words.unvalued`: "Paused no value"). It said the column's name alone.
- When a key chooses another value within a stop (Up and Down over time, Left and Right on a dumbbell's row), `<Chart>`'s live region says the stop's name with it ("Feb, Tasks 4"). It said the value alone ("Tasks 4"), with no mark named.
- A currency's places are read from Intl once a locale's writer, not once a value written: a table or a chart of thousands of amounts writes them a third to a half faster. Every value is written as it was.
- A reader's table with no `caption` is named by the summary's first sentence ("Bar chart of Revenue, 2 rows"). It had no name.
- On a page themed by the charts' `THEMES` alone, with no `--dd-accent`, a chart's focus ring is the palette's first colour. It drew none.
- `renderSvg(scene, { theme })` paints the theme's surface behind the picture, so a picture that stands alone reads on any page: `THEMES.dark`'s near-white words on a white email were all but unreadable. It painted nothing behind it. Without a theme, nothing changes: the page's own surface shows through.
- A tile whose renderer throws says "This tile could not be drawn." (a new message, `messages.tileFailed`) in the tile's own error state, the one a refused query shows, and every other tile and the dashboard go on; the error itself goes to the new `onError` and to the console, never to the viewer; it tries again when its answer, its widget or the renderers change. It took the whole dashboard down (in Vue, the whole `<Dashboard>` said it could not be loaded). The widget builder's preview does the same. `DashboardsProvider` takes an `onError`, told in one object (`TileError`) what threw, the widget's `widgetId` and `kind` (`"preview"` in the builder), and React's `componentStack`; Vue's `@error` hears it as `(error, tile)`, the tile's `widgetId`, `kind` and `componentStack` second.
- A chart's refusal of where it is drawn is named at `env`: `env.width`, `env.height`, `env.measure` ("Expected a function that measures text, such as tableMeasure."). It was named `width`, `height` and `measure`, the last the same name as a missing `options.measure`, which now says "Expected a measure, such as measure("Sessions")." where it said "Expected an object.".
- A number where text belongs (a label, a key, a link's end, a long row's row) is refused with the fix: "Expected text. Convert a number with String() before drawing.". It said "Expected text.".
