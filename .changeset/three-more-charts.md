---
"derive-dashboards": minor
---

The charts entry draws three more kinds: the parts of a whole, a treemap and a flow.

- `partsChart` draws the parts of one whole as a single bar cut into segments, each as long as its share, labelled on the parts with their share and value; labels that would collide slide apart and are tied to their segments by thin leaders. Past the palette's six colours, or too thin to point at, the smallest parts fold into one grey Other. A part with no value or below zero is named in rows under the bar, not drawn.
- `treemapChart` draws the parts of one whole as cells whose areas are their shares, largest first from the top left, in one hue. Cells write as much as fits; parts too small to point at fold into Other; a value missing, zero or below zero has no cell and is named under the plot.
- `flowChart` draws where a quantity goes, stage by stage, from `{ links, nodes }`: bars as tall as what passes through them, joined by ribbons as thick as what took each path. A node may stand for a good, bad or neutral outcome; `branches: true` gives each branch its own colour.

Their words are in `Words` with the rest, English unless a host gives its own: `other`, `holds` ("Other (4)"), `share`, `notDrawn`, and `flow` and `parts` groups. A host's table written before keeps working: each new word is optional there.

A pointer inside a stop's band now finds that stop even where another stop's centre is nearer (a large treemap cell beside a small one), and a stop can name an `outline` it is found inside and lit by (a flow's ribbon). No chart drawn before finds anything different.
