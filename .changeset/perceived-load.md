---
"derive-dashboards": minor
---

A board can draw its host's shell while it reads the dashboard: `<Dashboard shell={…}>` draws the tabs, titles and tile frames at once, asks for no tile until the real document arrives, and keeps the link's filters. `useBoardShell()` tells a tile renderer it is drawn in the shell. Waiting tiles show their chart's neutral shape; only tiles a request asks for show they are at work. Notes are read once the board has its document, per dashboard, and again on `refreshKey`.
