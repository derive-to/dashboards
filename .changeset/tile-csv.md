---
"derive-dashboards": minor
---

A tile's answer can be saved as a CSV file. Every tile with rows has a CSV button beside Rows; the file is made in the browser from the answer the tile already holds, and is named by the tile's title. Numbers are written as their own digits, so an exact amount keeps every one and a spreadsheet reads a number; a money column's heading carries its currency and a duration's says seconds; a percent is in percent points with its sign. Fields are quoted as RFC 4180 asks, and a text that begins as a formula does is led by an apostrophe.

`<DashboardsProvider csv={false}>` leaves the button out. For a button of your own: `csvOf(answer, messages)` and `exportRows(answer, messages)` from `derive-dashboards/react`. `Messages` has two new words, `csv` and `csvOf`.
