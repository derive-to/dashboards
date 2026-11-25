---
"derive-dashboards": minor
---

The charts entry draws five more kinds: the parts of a whole, bars split into parts, a treemap, a flow and a swarm.

- `partsChart` draws the parts of one whole as a single bar cut into segments, each as long as its share, labelled on the parts with their share and value; labels that would collide slide apart and are tied to their segments by thin leaders. Past the palette's six colours, or too thin to point at, the smallest parts fold into one grey Other. A part with no value or below zero is named in rows under the bar, not drawn.
- `stackChart` draws bars by category, each split into the same parts, from `{ rows, parts, values[row][part] }`: stacked with each row's total at its end, as shares of each row (`arrange: "share"`), or side by side (`"grouped"`), which is how a rate or an average is always drawn. A legend names the parts in palette order; past six, the smallest fold into Other. A missing value, or one below zero in a stack, has no segment and is named under the rows.
- `treemapChart` draws the parts of one whole as cells whose areas are their shares, largest first from the top left, in one hue. Cells write as much as fits; parts too small to point at fold into Other, or are left out and named when they are too small to find even together; a value missing, zero or below zero has no cell and is named under the plot.
- `flowChart` draws where a quantity goes, stage by stage, from `{ links, nodes }`: bars as tall as what passes through them, joined by ribbons as thick as what took each path. A node may stand for a good, bad or neutral outcome; `branches: true` gives each branch its own colour.
- `swarmChart` draws every point as its own dot along one value axis, piled where values are close, a row per group, with a dashed line at the median of each row of three or more points. When the piles do not fit, it first drops the medians' names (the lines stay, and the line under the plot says what they are), and past that each dot stands for 2, 5, 10 or more points, and the line under the plot says so. `unit` names what the points are ("Each dot is 10 accounts").

Their words are in `Words` with the rest, English unless a host gives its own: `other`, `holds` ("Other (4)"), `otherPlus` ("Other +3"), `share`, `total`, `belowZero`, `notDrawn`, and `flow`, `parts` and `swarm` groups. A host's table written before keeps working: each new word is optional there.

A pointer inside a stop's band now finds that stop even where another stop's centre is nearer (a large treemap cell beside a small one), and a stop can name an `outline` (a flow's ribbon), a radius `r` (a swarm's dot), or more `boxes` beside its band (a flow's node, found on its bar and on its label) it is found inside. No chart drawn before finds anything different.

A point's `group` that is not text, a row's `text` that is not text (in a bar, funnel, parts or treemap chart), a stack's `texts` entry that is not text, a swarm `focus` key no point has, and a measure's `exact` that is not a function, are refused with a `ChartInputError` at their path.

A scatter's sized dots now have areas in proportion to their sizes, between a least and a most radius, as a swarm's do; before, the least radius was added to every dot, so small sizes were drawn too large. A heat grid with no cell below zero shades as deep as its own colour allows. A row whose name is the host's word for Other is no longer taken as Other when it says `other: false`.

A value axis given room for few steps keeps to that room where an axis ending on a tick fits it: 15,001 and 60,001 with room for two steps read 40,000 and 80,000, where four ticks were drawn before.
