/-!
# Exact numbers cannot outgrow their limit

An exact measure sums a linear row expression c1*x1 + ... + cn*xn. The model allows at most
16 terms, coefficients below 2^31, operands below 10^38 (a 64-bit integer or a `numeric(38)`),
and a table holds at most 2^63 rows. These theorems show that every such sum stays below
10^70, far inside the limit of 10^100, so no aggregate needs a size check and none can fail
for size, whether its group is returned or only ranked and discarded.
-/
namespace Kernel

/-- One term c*x is below 2^31 * 10^38. -/
theorem term_bound (c x : Int) (hc : c.natAbs < 2 ^ 31) (hx : x.natAbs < 10 ^ 38) :
    (c * x).natAbs < 2 ^ 31 * 10 ^ 38 := by
  rw [Int.natAbs_mul]
  exact Nat.mul_lt_mul'' hc hx

/-- A sum of values, each at most `bound` in size, is at most their count times `bound`. -/
theorem sum_bound (values : List Int) (bound : Nat) (h : ∀ v ∈ values, v.natAbs ≤ bound) :
    values.sum.natAbs ≤ values.length * bound := by
  induction values with
  | nil => simp
  | cons v rest ih =>
    have hv : v.natAbs ≤ bound := h v (by simp)
    have hrest : rest.sum.natAbs ≤ rest.length * bound := ih (fun w hw => h w (by simp [hw]))
    simp only [List.sum_cons, List.length_cons]
    calc (v + rest.sum).natAbs
        ≤ v.natAbs + rest.sum.natAbs := Int.natAbs_add_le _ _
      _ ≤ bound + rest.length * bound := Nat.add_le_add hv hrest
      _ = (rest.length + 1) * bound := by rw [Nat.add_mul, Nat.one_mul, Nat.add_comm]

/-- One row: at most 16 terms, each below 2^31 * 10^38. -/
theorem row_bound (terms : List Int) (hcount : terms.length ≤ 16)
    (hterm : ∀ t ∈ terms, t.natAbs ≤ 2 ^ 31 * 10 ^ 38) :
    terms.sum.natAbs ≤ 16 * (2 ^ 31 * 10 ^ 38) :=
  Nat.le_trans (sum_bound terms _ hterm) (Nat.mul_le_mul_right _ hcount)

/-- The arithmetic fact: 2^63 rows of 16 terms of 2^31 * 10^38 stay below 10^70. -/
theorem limit_arithmetic : 2 ^ 63 * (16 * (2 ^ 31 * 10 ^ 38)) < 10 ^ 70 := by decide

/-- AGGREGATE BOUND: the sum over at most 2^63 rows is below 10^70. -/
theorem aggregate_bound (rows : List Int) (hcount : rows.length ≤ 2 ^ 63)
    (hrow : ∀ r ∈ rows, r.natAbs ≤ 16 * (2 ^ 31 * 10 ^ 38)) :
    rows.sum.natAbs < 10 ^ 70 :=
  Nat.lt_of_le_of_lt
    (Nat.le_trans (sum_bound rows _ hrow) (Nat.mul_le_mul_right _ hcount))
    limit_arithmetic

/-- And 10^70 is inside the limit a cell may hold. -/
theorem bound_inside_limit : 10 ^ 70 < 10 ^ 100 := by decide

end Kernel
