/-!
# Totals and Other

A grouped query shows the top groups and folds every other row into Other. Whatever groups
are kept, the shown rows and Other partition the input, so for an additive measure they add
up to the total exactly. The oracle in `packages/core/src/oracle/levels.ts` builds Other from
the rows not kept, which is the `filter` below.
-/
namespace Kernel

/-- Every row is either kept or in Other, never both, never neither. -/
theorem kept_and_other_partition {α} (rows : List α) (kept : α → Bool) :
    (rows.filter kept).length + (rows.filter (fun r => !kept r)).length = rows.length := by
  induction rows with
  | nil => rfl
  | cons r rest ih =>
    cases h : kept r <;> simp [List.filter_cons, h] <;> omega

/-- ADDITIVE MEASURES: the kept rows' sum plus Other's sum is the total, for any choice of
groups and any value per row. -/
theorem kept_plus_other_is_total {α} (rows : List α) (kept : α → Bool) (value : α → Int) :
    ((rows.filter kept).map value).sum + ((rows.filter (fun r => !kept r)).map value).sum
      = (rows.map value).sum := by
  induction rows with
  | nil => rfl
  | cons r rest ih =>
    cases h : kept r <;> simp [List.filter_cons, h] <;> omega

/-- Keeping the top N never keeps more than N groups. -/
theorem top_n_at_most {α} (groups : List α) (n : Nat) : (groups.take n).length ≤ n :=
  List.length_take_le n groups

end Kernel
