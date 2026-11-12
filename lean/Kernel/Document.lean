/-!
# The dashboard document

A model of the command reducer in `packages/core/src/document/reduce.ts`: widgets, the
layout of the main tab, the lock and the title. A refused command leaves the document as it
was. The theorems say what no sequence of edits can break.
-/
namespace Kernel.Document

structure Doc where
  widgets : List String
  layout : List String
  lock : List String
  title : String

inductive Cmd where
  | widgetAdd (id : String)
  | widgetRemove (id : String)
  | lockSet (id : String)
  | lockRemove (id : String)
  | metaSet (title : String)

/-- One command: the new document, or `none` when it is refused. -/
def step (d : Doc) : Cmd → Option Doc
  | .widgetAdd id =>
    if d.widgets.contains id then none
    else some { d with widgets := d.widgets ++ [id], layout := d.layout ++ [id] }
  | .widgetRemove id =>
    if d.widgets.contains id then
      some { d with widgets := d.widgets.filter (· != id), layout := d.layout.filter (· != id) }
    else none
  | .lockSet id => some { d with lock := if d.lock.contains id then d.lock else d.lock ++ [id] }
  | .lockRemove id =>
    if d.lock.contains id then some { d with lock := d.lock.filter (· != id) } else none
  | .metaSet t => if t == "" then none else some { d with title := t }

/-- A refused command changes nothing. -/
def apply (d : Doc) (c : Cmd) : Doc := (step d c).getD d

def isLockCommand : Cmd → Bool
  | .lockSet _ | .lockRemove _ => true
  | _ => false

/-! ## Theorems -/

/-- ONLY LOCK COMMANDS TOUCH THE LOCK: every other edit leaves it exactly as it was, so an
editor without `manage` can make any of them. -/
theorem lock_kept (d : Doc) (c : Cmd) (h : isLockCommand c = false) :
    (apply d c).lock = d.lock := by
  cases c <;> simp [isLockCommand] at h <;> simp only [apply, step] <;> split <;> rfl

/-- NO DANGLING LAYOUT: if every layout item names a widget, it still does after any edit. -/
theorem layout_within_widgets (d : Doc) (c : Cmd)
    (h : ∀ x ∈ d.layout, x ∈ d.widgets) : ∀ x ∈ (apply d c).layout, x ∈ (apply d c).widgets := by
  cases c with
  | widgetAdd id =>
    simp only [apply, step]
    split
    · exact h
    · intro x hx
      simp only [Option.getD_some, List.mem_append, List.mem_singleton] at hx ⊢
      rcases hx with hx | hx
      · exact Or.inl (h x hx)
      · exact Or.inr hx
  | widgetRemove id =>
    simp only [apply, step]
    split
    · intro x hx
      simp only [Option.getD_some, List.mem_filter] at hx ⊢
      exact ⟨h x hx.1, hx.2⟩
    · exact h
  | lockSet id => simpa [apply, step] using h
  | lockRemove id =>
    simp only [apply, step]
    split <;> simpa using h
  | metaSet t =>
    simp only [apply, step]
    split <;> simpa using h

/-- NO DUPLICATE WIDGETS: widget ids stay distinct after any edit. -/
theorem widgets_distinct (d : Doc) (c : Cmd) (h : d.widgets.Nodup) :
    (apply d c).widgets.Nodup := by
  cases c with
  | widgetAdd id =>
    simp only [apply, step]
    split
    · exact h
    · rename_i hnot
      simp only [Option.getD_some]
      refine List.nodup_append.mpr ⟨h, List.pairwise_singleton _ id, ?_⟩
      intro a ha b hb
      simp only [List.mem_singleton] at hb
      subst hb
      intro heq
      subst heq
      exact hnot (by simpa using ha)
  | widgetRemove id =>
    simp only [apply, step]
    split
    · exact List.Nodup.sublist List.filter_sublist h
    · exact h
  | lockSet id => simpa [apply, step] using h
  | lockRemove id =>
    simp only [apply, step]
    split <;> simpa using h
  | metaSet t =>
    simp only [apply, step]
    split <;> simpa using h

/-- A refused command changes nothing at all. -/
theorem refused_is_unchanged (d : Doc) (c : Cmd) (h : step d c = none) : apply d c = d := by
  simp [apply, h]

end Kernel.Document
