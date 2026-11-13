---
"@derive-to/dashboards-core": minor
---

A segmented tile that compares periods runs fewer statements: a ranking no longer reads the earlier period unless a formula does, grouping sets rank several dimensions under a comparison too, and the kept rows and Other's are read together in the earlier period as in the period asked. The comparison period of a grouped query reads only the groups the period asked has, where no decimal column is checked for NaN. A number filter with an integer literal also bounds the column as stored, so a plain index on it answers; day and week buckets divide in integers.

Breaking: the model issue `TABLE_MISSING` (a source whose table name is empty) is now `TABLE_EMPTY`.
