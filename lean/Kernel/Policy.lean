/-!
# Row policies

Which rule of a row policy applies to a principal, and what it allows. It mirrors
`packages/core/src/policy/match.ts` and `bind.ts`.

A policy filter is modelled by the one thing binding cares about: which viewer values it
needs. What the bound filter then does to rows is the subject of `Access.lean`.
-/
namespace Kernel

inductive Channel where
  | user | publicLink | server
  deriving DecidableEq, Repr

structure Viewer where
  id : String
  roles : List String
  attrs : List (String × List String)

/-- Who a request runs as. Only a user has a viewer. -/
inductive Principal where
  | user (viewer : Viewer)
  | publicLink
  | server (rule : String)

/-- A value taken from the viewer. -/
inductive Ref where
  | id | roles | attr (key : String)

inductive Allow where
  | all
  | none
  | filter (needs : List Ref)

structure Rule where
  name : Option String
  /-- `none` means the rule names no channel, which makes it a rule for users only. -/
  channels : Option (List Channel)
  roles : Option (List String)
  attribute? : Option (String × List String)
  allow : Allow

def attrValues (v : Viewer) (key : String) : List String := (v.attrs.lookup key).getD []

def Rule.channelList (r : Rule) : List Channel := r.channels.getD [.user]

def Rule.unconditional (r : Rule) : Bool := r.roles.isNone && r.attribute?.isNone

def viewerMatches (r : Rule) (v : Viewer) : Bool :=
  (match r.roles with
    | none => true
    | some roles => roles.any fun role => v.roles.contains role)
  &&
  (match r.attribute? with
    | none => true
    | some (key, allowed) => (attrValues v key).any fun value => allowed.contains value)

/-- Whether a rule applies to a principal. Channel first. -/
def ruleMatches (r : Rule) : Principal → Bool
  | .user v => r.channelList.contains .user && viewerMatches r v
  | .publicLink => r.channelList.contains .publicLink && r.unconditional
  | .server name => r.channelList.contains .server && r.unconditional && r.name == some name

def viewerValues (v : Viewer) : Ref → List String
  | .id => if v.id == "" then [] else [v.id]
  | .roles => v.roles
  | .attr key => attrValues v key

/-- What a policy allows: every row, no row, or the rows passing rule number `rule`'s filter. -/
inductive Outcome where
  | all
  | none
  | filter (rule : Nat)
  deriving DecidableEq, Repr

def bindRule (index : Nat) (r : Rule) (p : Principal) : Outcome :=
  match r.allow with
  | .all => .all
  | .none => .none
  | .filter needs =>
    match p with
    | .user v => if needs.all (fun ref => !(viewerValues v ref).isEmpty) then .filter index else .none
    | _ => if needs.isEmpty then .filter index else .none

def bindFrom (index : Nat) : List Rule → Principal → Outcome
  | [], _ => .none
  | r :: rest, p => if ruleMatches r p then bindRule index r p else bindFrom (index + 1) rest p

/-- The first rule that applies wins. -/
def bind (rules : List Rule) (p : Principal) : Outcome := bindFrom 0 rules p

/-! ## Theorems -/

/-- A policy with no rules allows no rows. -/
theorem no_rules_no_rows (p : Principal) : bind [] p = .none := rfl

/-- If no rule applies, no rows are allowed. -/
theorem no_match_no_rows (rules : List Rule) (p : Principal)
    (h : ∀ r ∈ rules, ruleMatches r p = false) : bind rules p = .none := by
  unfold bind
  generalize 0 = i
  induction rules generalizing i with
  | nil => rfl
  | cons r rest ih =>
    have hr : ruleMatches r p = false := h r (by simp)
    simp only [bindFrom, hr]
    exact ih (fun r' hr' => h r' (by simp [hr'])) (i + 1)

/-- FAIL CLOSED: "every row" is only ever the answer of a rule that applies and says so. -/
theorem all_needs_a_rule (rules : List Rule) (p : Principal) (h : bind rules p = .all) :
    ∃ r ∈ rules, ruleMatches r p = true ∧ r.allow = .all := by
  unfold bind at h
  generalize 0 = i at h
  induction rules generalizing i with
  | nil => simp [bindFrom] at h
  | cons r rest ih =>
    simp only [bindFrom] at h
    by_cases hm : ruleMatches r p = true
    · simp only [hm, if_true] at h
      refine ⟨r, by simp, hm, ?_⟩
      unfold bindRule at h
      cases ha : r.allow with
      | all => rfl
      | none => simp [ha] at h
      | filter needs =>
        simp only [ha] at h
        cases p <;> simp at h <;> split at h <;> simp at h
    · simp only [hm] at h
      obtain ⟨r', hr', hrest⟩ := ih (i + 1) (by simpa using h)
      exact ⟨r', by simp [hr'], hrest⟩

/-- A rule that names no channel never applies to a public link. -/
theorem no_channel_not_public (r : Rule) (h : r.channels = none) :
    ruleMatches r .publicLink = false := by
  simp [ruleMatches, Rule.channelList, h]

/-- A rule that names no channel never applies to a server job. -/
theorem no_channel_not_server (r : Rule) (name : String) (h : r.channels = none) :
    ruleMatches r (.server name) = false := by
  simp [ruleMatches, Rule.channelList, h]

/-- A server job runs only under the rule it names. -/
theorem server_runs_its_named_rule (r : Rule) (name : String)
    (h : ruleMatches r (.server name) = true) : r.name = some name := by
  simp [ruleMatches] at h
  exact h.2

/-- A rule with a role condition never applies where there is no viewer. -/
theorem role_rule_needs_a_viewer (r : Rule) (roles : List String) (h : r.roles = some roles) :
    ruleMatches r .publicLink = false := by
  simp [ruleMatches, Rule.unconditional, h]

/-- A filter that needs a viewer value the viewer does not have allows no rows. -/
theorem missing_value_no_rows (index : Nat) (r : Rule) (v : Viewer) (needs : List Ref) (ref : Ref)
    (hallow : r.allow = .filter needs) (hin : ref ∈ needs) (hmissing : viewerValues v ref = []) :
    bindRule index r (.user v) = .none := by
  have : needs.all (fun ref => !(viewerValues v ref).isEmpty) = false := by
    simp only [List.all_eq_false]
    exact ⟨ref, hin, by simp [hmissing]⟩
  simp [bindRule, hallow, this]

/-- Where there is no viewer, a filter that needs any viewer value allows no rows. -/
theorem viewer_filter_no_rows_on_link (index : Nat) (r : Rule) (needs : List Ref) (ref : Ref)
    (hallow : r.allow = .filter needs) (hin : ref ∈ needs) :
    bindRule index r .publicLink = .none := by
  have : needs.isEmpty = false := by cases needs <;> simp_all
  simp [bindRule, hallow, this]

end Kernel
