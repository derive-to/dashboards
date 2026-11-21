---
"derive-dashboards": patch
---

Two things about a table in a narrow tile.

- **A table a little too wide keeps its columns.** It became cards as soon as its columns did not fit a tile under 480px, so a four-column table in a half-width tile on a laptop was a card a row, three times as tall. It is first drawn tighter, still in columns: column names break over lines, words break before they push the numbers out, and bars are shorter. Only when that is not enough does it become cards, or scroll in a wider tile. The table says so as `data-layout="tight"`.
- **A card's value sits beside its column's name where cells open a drill.** The button that opens a cell took the whole width, so every value fell to the line under its label and a value's bar was lost. The button now holds the label too and lays the line as the cell does: label and value on one line, the bar under them, and the whole line opens the cell.
