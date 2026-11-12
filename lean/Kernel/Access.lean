import Kernel.Filter
/-!
# The access kernel

What a viewer can see through a tile. The filter that runs is always

    tenant AND policy AND every lock AND every required filter AND the query AND plugin additions

The theorems below say that no row escapes the tenant, the policy or a lock, whatever the
query and the plugins are, and that a plugin can only remove rows.
-/
namespace Kernel

structure Composed where
  /-- The tenant predicate: this row belongs to the viewer's tenant. -/
  tenant : Filter
  /-- The row policy bound for this viewer. -/
  policy : Filter
  /-- Every lock entry of the dashboard and of the link. -/
  locks : List Filter
  /-- The host's required filters. -/
  required : List Filter
  /-- The stored or free query's own filter, with scope and picks applied. -/
  query : Filter
  /-- What plugins added. -/
  deltas : List Filter

/-- The filter that runs. -/
def effective (c : Composed) : Filter :=
  .all (c.tenant :: c.policy :: (c.locks ++ c.required ++ c.query :: c.deltas))

/-- The rows a viewer sees. -/
def visible (c : Composed) (rows : List Row) : List Row :=
  rows.filter fun row => eval row (effective c)

/-- A visible row passes every part of the effective filter. -/
theorem visible_passes (c : Composed) (rows : List Row) (row : Row) (h : row ∈ visible c rows) :
    ∀ f ∈ c.tenant :: c.policy :: (c.locks ++ c.required ++ c.query :: c.deltas),
      eval row f = true := by
  have hpass : eval row (effective c) = true := (List.mem_filter.mp h).2
  simpa [effective, eval] using (evalAll_iff row _).mp hpass

/-- Nothing is invented: every visible row is one of the rows. -/
theorem visible_is_a_row (c : Composed) (rows : List Row) (row : Row)
    (h : row ∈ visible c rows) : row ∈ rows :=
  (List.mem_filter.mp h).1

/-- TENANCY: every visible row belongs to the viewer's tenant. -/
theorem visible_in_tenant (c : Composed) (rows : List Row) (row : Row)
    (h : row ∈ visible c rows) : eval row c.tenant = true :=
  visible_passes c rows row h c.tenant (by simp)

/-- ROW POLICY: every visible row is allowed by the viewer's policy. -/
theorem visible_allowed_by_policy (c : Composed) (rows : List Row) (row : Row)
    (h : row ∈ visible c rows) : eval row c.policy = true :=
  visible_passes c rows row h c.policy (by simp)

/-- LOCKS: every visible row is inside every lock, whatever the query and the plugins are. -/
theorem visible_inside_every_lock (c : Composed) (rows : List Row) (row : Row)
    (h : row ∈ visible c rows) : ∀ lock ∈ c.locks, eval row lock = true := by
  intro lock hlock
  exact visible_passes c rows row h lock (by simp [hlock])

/-- REQUIRED: every visible row passes every required filter. -/
theorem visible_passes_required (c : Composed) (rows : List Row) (row : Row)
    (h : row ∈ visible c rows) : ∀ r ∈ c.required, eval row r = true := by
  intro r hr
  exact visible_passes c rows row h r (by simp [hr])

/-- PLUGINS ONLY NARROW: a row visible with plugin additions is visible without them. -/
theorem plugins_only_narrow (c : Composed) (rows : List Row) (row : Row)
    (h : row ∈ visible c rows) : row ∈ visible { c with deltas := [] } rows := by
  have hall := visible_passes c rows row h
  refine List.mem_filter.mpr ⟨visible_is_a_row c rows row h, ?_⟩
  simp only [effective, eval]
  refine (evalAll_iff row _).mpr ?_
  intro f hf
  apply hall f
  have parts : f = c.tenant ∨ f = c.policy ∨ f ∈ c.locks ∨ f ∈ c.required ∨ f = c.query := by
    simpa using hf
  simp only [List.mem_cons, List.mem_append]
  rcases parts with h | h | h | h | h <;> simp [h]

/-- A QUERY CANNOT WIDEN: changing the query never shows a row outside tenant, policy and locks. -/
theorem any_query_stays_inside (c : Composed) (q : Filter) (rows : List Row) (row : Row)
    (h : row ∈ visible { c with query := q } rows) :
    eval row c.tenant = true ∧ eval row c.policy = true ∧ ∀ lock ∈ c.locks, eval row lock = true :=
  let c' : Composed := { c with query := q }
  ⟨visible_in_tenant c' rows row h, visible_allowed_by_policy c' rows row h,
   visible_inside_every_lock c' rows row h⟩

end Kernel
