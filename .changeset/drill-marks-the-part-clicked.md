---
"derive-dashboards": minor
---

The drill's modal marks the one value that was clicked, in more charts, and has Share in its head.

- Where one place on a chart holds several values (a stack's parts, a group's columns), only the part that was clicked keeps its strength in the modal's tile; the parts beside it fade back with the rest. It was the whole column. Along lines that cross a period, only the clicked line's point is lit. `<Chart held>` does this on its own; `heldNodes(scene, stop, items)` takes the stop's held values as a third argument for a renderer that draws its own.
- The Recharts tiles mark the value too: a bar tile fades back every bar but the one the drill started from, and a line tile keeps a dot on its point. They marked none.
- The modal's head has Share. The dashboard's own Share is behind the modal while a drill is open, where nothing can be pressed, and the link it copies is the one with the drill in it; the modal's copies the same link. It is left out wherever the dashboard's is (a dashboard not yet published). Where the clipboard is refused, the link to copy by hand opens there, and Escape closes that alone.
- Still a known gap: a drill opened from a link marks no value in the modal's tile.
