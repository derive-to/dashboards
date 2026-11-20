---
"derive-dashboards": minor
---

Table widgets can open grouped comparisons from specific row labels and expand a group by a second field. The built-in drill gives comparisons and full record tables a wide dialog. Clients that call the drill endpoint directly receive a `comparison` view with its measures and totals in `view.answer`. This view omits the single-measure `summary`.

Custom table renderers can open a group with `drill.compare` or create the initial state with `drillFrom(origin, drill, { row, view })`. Hosts can type the configuration with `ComparisonFields<Field>` and `DisplayOf<"table", Field>`. A code-defined dashboard that fails startup validation raises `DashboardDocumentError` with field-level issues.
