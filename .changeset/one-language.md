---
"derive-dashboards": minor
---

One way to draw each kind of thing. The parts of the library were built at different times and each had come to draw a button, a chip, a label or a chosen item a little differently. They now share a few numbers and a few rules, and a test reads every rule of the stylesheet to keep it so.

- **Square by default.** A tile's corner is 4px (`--dd-radius` was 12px). Set `--dd-radius: 12px` to keep the look you had.
- **Nothing is a pill.** A chip is cornered as a button is. `--dd-radius-pill` is gone; a skin that set it can drop the line. A bar in a table or the drill, a heat cell and a tick box share one small corner, `--dd-radius-mark`, the corner the chart kit gives a bar. A heat grid's large cells are cornered as its small ones are (they were 5px).
- **What is chosen is said one way.** A pressed chip or segment has the edge of `--dd-primary` (ink, unless you set it) and a wash of it, `--dd-chosen`. The widget builder's chart kinds and its segmented choices were filled with the accent, and the drill's fields with solid ink, which read as a second main action under a filled Save. A ticked box is filled, as before. The chosen row of a list (a date preset, History's chosen version, the open dashboard in a list) has the same wash with its words heavier; History's and the list's were tinted with the accent. The row under the arrow keys in the field picker has the wash alone. The open tab is underlined in ink, as before. The accent is no longer used for what is chosen: it is the default palette's first colour, and is kept for focus, links and the data.
- **A row that opens what is behind a value is tinted with the data's colour.** A table's row under a pointer was tinted with the accent while the row that was open was tinted with the first series colour; both are the first series colour now, as the drill's rows are.
- **A draft's count of changes is a word in a tint**, not a boxed button between Undo and Discard. The builder's hint under the chart kinds and the guide lines of its filter groups are in the neutral wash and the rule's colour, where they were in the accent's tint.
- **One chip.** The builder's chips, the drill's field chips and its "only" toggle, and Reset are one chip: 28px tall, 13px at weight 500. They were 27, 30 and 25 pixels tall in three shapes.
- **One height for a control.** `--dd-control` (32px) is a button's, a field's and a filter's; `--dd-control-small` (28px) is a chip's and a segment's. The builder's fields were 30px beside 32px buttons.
- **One shadow.** The drill's window, a chart's tooltip and a tile being dragged cast `--dd-pop-shadow`, as a popover does; each had a shadow of its own. The drill's window is cornered as a tile is (it was 4px rounder).
- **Labels are in the case they were written in.** The builder's section names ("Measure", "Group by"), a panel's headings and a list's group names were small capitals at weight 700. They are 12px at weight 500, in the quiet ink. A badge in a table, a status in a list and a tile's change mark are one badge.
- **Three weights.** 400, 500 and 600, where there were nine (475, 550, 560, 620, 650 and 700 among them). A button's word is 500, as a filter's is; they stood side by side in the header at two weights. Nothing is smaller than 12px.
- **Add is a word in ink.** The builder's "+ Add" beside a section's name was the only blue text in the editor.
- **The wash under a pointer is a tint of the ink** (`--dd-hover`), so it shows on a dark surface; it was a mid grey that all but vanished there. The filter bar's follows it.
- **A field in focus has the ring a button has.** The builder's search and an open entry had a border and a glow.

New variables: `--dd-radius-mark`, `--dd-control`, `--dd-control-small`, `--dd-chosen`. Gone: `--dd-radius-pill`. `--dd-tooltip-radius` and `--dd-fb-height` now follow `--dd-radius-control` and `--dd-control`.
