---
"derive-dashboards": patch
---

Every public chart function checks its input before reading it and refuses a wrong shape with a `ChartInputError` naming the path: rows that are not a list, a measure left out, a misspelt grain, a `focus` key that names no series (it used to grey every series), a grid whose values do not match its rows, and a width or height that is not a number of pixels above zero (it used to write `viewBox="0 0 NaN 200"`). `renderSvg` refuses a scene of no size. Before, these threw a raw `TypeError` from deep inside, or drew a wrong picture.
