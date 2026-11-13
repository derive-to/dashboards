---
"@derive-to/dashboards-react": patch
"derive-dashboards": patch
---

Review shows one card per widget whose changes no longer apply, and its Drop drops them all, so publishing is never stuck. Escape in the widget builder never throws away unsaved work: a picker takes its own Escape, and with changes it moves focus to Cancel. Undo, Redo and Review keep focus while busy (the last Undo hands it to Redo); a discard says so and returns focus to Edit; closing a picker returns focus to its section; a keyboard move is announced where the tile ends up. With the review open, Cmd+Enter publishes. A tile cannot be resized below two columns by two rows. A tile pushed by another's change no longer counts as moved, in the change list or the history marks. An empty new dashboard does not offer Review and publish; an unpublished draft has no Copy link; an unreachable server says so plainly; a measure label is not followed by its own aggregate again.
