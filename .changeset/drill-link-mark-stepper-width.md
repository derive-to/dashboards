---
"derive-dashboards": minor
---

The drill's modal marks the row of a drill opened from a link, steps along the marks beside it, and takes a width from the host.

- A drill opened from a link (Share, a reload, Back to another row's) marked no value in the modal's tile: no click on the page said which mark it was of. Its tile now marks the row the drill's first step names, the one row with the step's values in the step's fields. Where no one row is so named (a step of Other or a search, a value the tile shows under another name, two rows alike) it still marks none: no mark is better than the wrong one.
- While the step shown is a mark of the tile, the header counts the marks beside it ("2 of 8") beside its field, with a button to the one before and the one after. The arrow keys do the same from anywhere in the panel that has no use of its own for them (a field, the tabs). They follow the order the tile reads its marks in, keep the view that is open, and are one step of history: Back leaves the drill. A renderer of your own that draws its marks in another order than `answer.rows` says so with `drill.order?.(marks)`; the chart tiles do, from the scene `<Chart onScene>` now gives.
- `--dd-drill-panel` sets a width again: how wide the details beside the tile are, in any length. They are that wide wherever the window has the room. It set the drawer's width before 0.16.0 and nothing since.
- New words, all optional: `drillBesideAt(at, count)`, `drillBesidePrevious` and `drillBesideNext`. Until a host translates them the header says "2 of 8", "Previous" and "Next".
- Not built: stepping between the rows of a deeper step. The count is of the tile's marks, so it shows at the drill's first step only.
