---
"derive-dashboards": minor
---

`introspect` reads the tables it is asked for. `connection.introspect({ tables: [{ schema, name }] })` answers for those tables only, each exactly as the whole read gives it, and on Postgres every statement is narrowed to them, so a host with a very large catalog can read the few tables it wants. On Postgres a foreign key now names the schema it points into (`references.schema`), a table's keys, foreign keys and checks come in one fixed order, and two tables whose schema and name join to the same dotted text (`ops."eu.runs"` and `"ops.eu".runs`) no longer get each other's columns, keys and checks.
