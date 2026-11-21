---
"derive-dashboards": patch
---

Drawing a chart again at a new size (a resize) redoes only its layout. What does not change with the width is worked out once a table or a list of values: the data cleaned, a histogram's values sorted (its median now read off the same sorted copy), and every bucket's name; date formatters are kept by their form. One resize step of a 12-tile dashboard's scenes and SVG goes from about 10.7 to 8.0 ms. A chart reads the data it is given once, so give new data as a new table or list rather than changing the old one in place.
