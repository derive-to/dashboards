---
"derive-dashboards": minor
---

The model check refuses a field it does not know. A misspelt `where` used to count every row, and a misspelt `policy` to show every row, because a field the library did not read was left alone. `validateModel` and `defineModel` now name each such field at its place, say what was likely meant, and list the fields the object does have (`MODEL_FIELD_UNKNOWN`):

```
sources.order.polcy: "polcy" is not a field of a source. Did you mean "policy"? Its fields are table, schema, sql, ...
```

- Every object of the model is checked: sources, joins, measures and dimensions by kind, filters, expressions, policies and their rules, and every hint. Maps by name (sources, measures, tenant columns, tones) take any name.
- A model that passed with a stray field is now refused until the field is removed or spelt right. The field is named beside every other problem of the model, in one pass.
- A value that must be an object, a map or a list and is something else is `MODEL_SHAPE`. A rule's `when` written as a list has none of `when`'s fields, so the rule used to match everyone.
- An object that must hold one of a few fields and holds none (a tenant binding, a source's policy, an expression, a filter) is `MODEL_SHAPE` with the nearest field named, where it used to crash a later check.
- `tenant: { shared: false }` is refused: the engine read the field's presence, so it meant shared and dropped the tenant filter.
- An unknown key of `records` is `MODEL_FIELD_UNKNOWN`, not `MODEL_SHAPE`. `records.link` still says where it went.
