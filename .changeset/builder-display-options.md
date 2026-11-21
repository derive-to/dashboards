---
"derive-dashboards": minor
---

The widget builder now sets how a tile looks. Under Options a person picks a number's main and second figure, ticks which of a table's columns draw bars or are shaded, draws its rows closer, writes amounts in full, picks a list row's title, subtitle, avatar, number and link, a bar's mark to read against, an area's shares and small multiples' own scales, and, for every kind, keeps the tile's own dates and says what it shows with no data. A widget opened for editing shows the options it was given and saves them back unchanged. An option that names an entry removed from the query, or that a new kind does not take, is dropped in the same change, so the builder never saves a display the server would refuse, and a line beside the preview says which options were cleared. Colours and a host's own display keys are kept as they were. A table's comparisons are kept too, but for the ones the server would refuse: all of them on a table left with no group or moved to another source, and any by a field the table now groups by.

A list's line under its title is ticked as the tile draws it: left alone, the tile writes every group the row does not show elsewhere, and those boxes are ticked. Unticking them all saves `subtitle: []`, which is a row with nothing under its title.

The Options' words are in `messages`: `optionNames` and `optionHelp` (by option name; give only the ones you translate), `optionAutomatic`, `optionNone`, `nothingToSet` and `optionsCleared(names)`.
