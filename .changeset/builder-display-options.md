---
"derive-dashboards": minor
---

The widget builder now sets how a tile looks. Under Options a person picks a number's main and second figure, ticks which of a table's columns draw bars or are shaded, draws its rows closer, writes amounts in full, picks a list row's title, subtitle, avatar, number and link, a bar's mark to read against, an area's shares and small multiples' own scales, and, for every kind, keeps the tile's own dates and says what it shows with no data. A widget opened for editing shows the options it was given and saves them back unchanged. An option that names an entry removed from the query, or that a new kind does not take, is dropped in the same change, so the builder never saves a display the server would refuse. Colours, a table's comparisons and a host's own display keys are kept as they were, but for comparisons on a table left with no group, which go with it.

The Options' words are in `messages`: `optionNames` and `optionHelp` (by option name; give only the ones you translate), `optionAutomatic`, `optionNone` and `nothingToSet`.
