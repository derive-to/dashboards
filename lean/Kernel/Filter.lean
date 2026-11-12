import Kernel.Values
/-!
# Filter trees

A filter is a tree of leaves joined by all, any and not. A row maps a member name to a value.
-/
namespace Kernel

abbrev Row := String → Val

inductive Filter where
  | all (fs : List Filter)
  | any (fs : List Filter)
  | not (f : Filter)
  | leaf (member : String) (op : Op) (values : List Val)

mutual
  /-- Whether a row passes a filter. -/
  def eval (row : Row) : Filter → Bool
    | .all fs => evalAll row fs
    | .any fs => evalAny row fs
    | .not f => !eval row f
    | .leaf member op values => Kernel.leaf op (row member) values

  def evalAll (row : Row) : List Filter → Bool
    | [] => true
    | f :: fs => eval row f && evalAll row fs

  def evalAny (row : Row) : List Filter → Bool
    | [] => false
    | f :: fs => eval row f || evalAny row fs
end

/-- `all` passes exactly when every part passes. -/
theorem evalAll_iff (row : Row) (fs : List Filter) :
    evalAll row fs = true ↔ ∀ f ∈ fs, eval row f = true := by
  induction fs with
  | nil => simp [evalAll]
  | cons f fs ih => simp [evalAll, ih]

/-- `any` passes exactly when some part passes. -/
theorem evalAny_iff (row : Row) (fs : List Filter) :
    evalAny row fs = true ↔ ∃ f ∈ fs, eval row f = true := by
  induction fs with
  | nil => simp [evalAny]
  | cons f fs ih => simp [evalAny, ih]

/-- Double negation changes nothing. -/
theorem not_not (row : Row) (f : Filter) : eval row (.not (.not f)) = eval row f := by
  simp [eval]

/-- De Morgan: not(all [f, g]) is any [not f, not g]. -/
theorem de_morgan_all (row : Row) (f g : Filter) :
    eval row (.not (.all [f, g])) = eval row (.any [.not f, .not g]) := by
  simp [eval, evalAll, evalAny, Bool.not_and]

/-- De Morgan: not(any [f, g]) is all [not f, not g]. -/
theorem de_morgan_any (row : Row) (f g : Filter) :
    eval row (.not (.any [f, g])) = eval row (.all [.not f, .not g]) := by
  simp [eval, evalAll, evalAny, Bool.not_or]

end Kernel
