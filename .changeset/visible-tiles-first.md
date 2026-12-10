---
"derive-dashboards": minor
---

Tiles a person looks at load first. The focused, linked and lead tiles and the tiles on screen are asked for alone, in their own stream, so they no longer share the server's connections with the tiles below the fold. Once a stream answers a tile, the next one may start beside it, at most two at once: one slow tile on screen holds back no tile off it, and a tile that comes on screen never waits for a stream off it. A failure that settles the whole board or every missing tile stops both streams. A host dashboard read (`HostedDashboards.get`) now names the widgets a tile, tile stream or records read runs (`at.widgets`); a host may serve a document holding just those, each as the whole document holds it. Absent, it serves the whole document as before.
