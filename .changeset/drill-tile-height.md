---
"derive-dashboards": patch
---

Two places in the drill's modal where words were written over other words, on the picture's side.

**A chart over time keeps its height when it is drawn at another width than it has on the page.** Since 0.21.0 a tile that would leave the details more than their widest (720 pixels) is drawn at the width they leave it, not at its own. A tile's cell is sized without looking at what it holds, and the modal gave such a tile no height: a table or a chart of rows was as tall as what it drew, but a chart that fills its box (columns over time, a line, an area) was drawn at no height at all. Its title was left alone at the top of the side, with the step over time's title written over it. A half-width chart did this in a window about 1,500 pixels wide, and a narrower chart in most windows.

Such a tile now keeps the height it has on the page. A tile whose height is its own (a table, a list, a chart of rows, a short state) is still as tall as what it draws at the new width: the stylesheet says so of its cell with `--dd-cell-height: auto`, which a stylesheet of your own that sizes a cell by what it holds (`contain: none`) should say too.

**The step over time is never shorter than what it draws.** Under a tall tile in a short window (a tile 500 pixels tall in a window of 800) it was held to its least height, 248 pixels. A title on two lines, or the note under its grains ("Chart covers …"), needs more than that, so the columns' dates were written over the grains. It is as tall as what it draws there, and the side scrolls.
