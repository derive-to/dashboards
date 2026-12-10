---
"derive-dashboards": minor
---

Tiles a person looks at load first. The focused, linked and lead tiles and the tiles on screen are asked for alone, in their own stream, so they no longer share the server's connections with the tiles below the fold. Once that stream answers a tile, the rest of the tab starts beside it: one slow tile on screen holds back no tile off it, and at most two streams run at once. A host dashboard read (`HostedDashboards.get`) now names the widgets a tile, tile stream or records read runs (`at.widgets`); a host may serve a document holding just those, each as the whole document holds it. Absent, it serves the whole document as before.
