# Hostile cases

Valid input a real host will send. Render every one in both themes at desktop and 375 px.

| Case | What it catches |
| --- | --- |
| Empty table, all null | A bare axis with no message; "0 rows" as the only words |
| One point, one bucket | Labels far from their mark; "January to January" |
| Two-letter names (US, UK, EU) | Names dropped when room is sized exactly |
| 60-character names, RTL (Arabic, Hebrew), CJK | Overflow, bidi order of name and value, truncation without a title |
| Values below 0.005, above 1e12, negative, mixed sign | "0" on every label, missing true minus, wrong baseline |
| 7, 12 and 40 series | Colours repeating or collapsing, a legend that eats the plot, an overflowing tooltip |
| A running period (today, this month) | A partial value read as a fall; no "so far" |
| Missing values in the middle | A zero drawn where there is a gap |
| Ties and equal values | Unstable order, overlapping labels |
| Unsorted and duplicate keys | Wrong order in summaries, merged or doubled marks |
| Daily data over a DST change, a non-UTC zone | Buckets an hour off, doubled or missing days |
| 160x100 tile, 400x240 tile, 1600x300 wide | Collided ticks, legends taller than the plot |
| No access, an error from the server, a slow response | A blank tile, zeros instead of "no access", no loading state |
| A viewer with keyboard only, touch only | Unreachable actions, a tap that commits before it shows |
