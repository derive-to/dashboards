---
"derive-dashboards": patch
---

A range that includes the current unit is resolved from one instant, now floored to `cache.quantum` (`requestInstant`), and the answer cache keys it by that same instant. Before, the cache floored now again in milliseconds while the engine floored it in microseconds and also read the unfloored now, so two requests in one quantum on either side of a unit's start (a day in a zone such as Asia/Kolkata, with a quantum of an hour) shared one cached answer for two different ranges. Near a unit's start the unit before now stays current until its quantum ends. `quantumProblems(value)` says what is wrong with a quantum that is not a whole number of seconds, 1 or more; such a quantum is refused, never read as 1 µs.

Text time reads RFC 3339 in full: a lower-case `t` and `z`, and a fraction of any length, cut to the microsecond the instant falls in (a range's end goes up to the next microsecond, so a range holds a value exactly when it holds the instant). The SQL engine reads text the same way. An invalid `Date` in a host's rows is counted unread (`VALUE_UNREAD`, status `partial`) instead of being read as null and counted nowhere.
