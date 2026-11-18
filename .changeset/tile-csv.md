---
"derive-dashboards": minor
---

A tile's answer can be saved as a CSV file. Every tile with rows has a CSV button beside Rows; the file is made in the browser from the answer the tile already holds, in the answer's order, and is named by the tile's title. Numbers are written as their own digits, as plain decimals, so an exact amount keeps every one and a spreadsheet reads a number; a money column's heading carries its currency and a duration's says seconds; a percent is in percent points with its sign. Fields are quoted as RFC 4180 asks, and a text that begins as a formula does is led by an apostrophe, your words for Other and a total included. The file's name is the title less what a file system refuses.

**On by default:** every tile with rows gets the button when you upgrade. `<DashboardsProvider csv={false}>` leaves it out. For a button of your own: `downloadCsv(title, csvOf(answer, messages))` saves the same file, and `csvOf(answer, messages)` and `exportRows(answer, messages)` give its text and its rows, all from `derive-dashboards/react`.

`Messages` has two new words, `csv` and `csvLabel`. A dictionary you pass as `messages` is laid over English, so nothing is needed there; an object you typed as a whole `Messages` needs both.
