---
"derive-dashboards": minor
---

A row that holds only number tiles is as tall as they are. While a dashboard is read on a screen wider than 720px, a row's height comes from its tiles: a tile asks for the rows it was given, whatever is in it, and a number tile asks for the lines it writes (at least 116px). A number beside a taller tile still fills its rows, and tiles keep their fixed rows while editing.

A placed tile carries `--dd-at-rows`, the rows it spans, beside `--dd-at-row`.
