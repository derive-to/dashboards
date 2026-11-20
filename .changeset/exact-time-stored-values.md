---
"derive-dashboards": minor
---

Time is exact to the microsecond from year 1 to 9999, and a stored value that does not read is counted, never dropped.

Instants are held as `bigint` microseconds (`Micros`), where a `number` lost a microsecond past about 2255: a one-day range from `2300-06-15T12:00:00.000001Z` counted the row a microsecond before it, and `9999-12-31T23:59:59.999999Z` fell into year 10000. `parseTextTime`, `momentMicros`, `resolveRange` and the bucket functions take and give `bigint`. Text time outside years 1 to 9999 names no instant.

One reader turns every stored time and amount into a value or an unread value with its reason (`readTime`, `readExact`), for the oracle, the reference `memorySource` and the SQL engine alike. Text time reads with `T` or a space and Postgres's whole-hour offset (`2026-11-20 10:00:00+00`). A `Date` reads as its instant, and an epoch column or an exact amount reads a `bigint` exactly. A value that does not read for its storage is left out and counted by column: the engine's answer carries `unread`, a `VALUE_UNREAD` warning names the column and the count, and the answer's status is `partial`. A NaN amount in a host's rows is refused (`NUMERIC_STORAGE`), as it is in Postgres.

A drill's sealed answer carries its resolved range as text (`range`), so its instants keep every microsecond through JSON.
