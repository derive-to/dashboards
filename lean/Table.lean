import Kernel
/-!
Prints the model's answer for every operator, value and operand list in a small world, as
one line of 0s and 1s. The TypeScript oracle enumerates the same cases in the same order and
must produce the same line.
-/
open Kernel

def world : List Val :=
  [.null, .str "", .str "a", .str "A", .str "ab", .str "b", .str "￿", .str "😀",
   .int (-1), .int 0, .int 1, .int 2, .bool true, .bool false]

def operandLists : List (List Val) :=
  [[]] ++ world.map (fun x => [x]) ++ world.flatMap (fun x => world.map fun y => [x, y])

/-- The 14 operators, in the order the TypeScript side lists them. -/
def ops : List Op :=
  [.pos .equals, .pos .isIn, .pos .contains, .pos .startsWith, .pos .gt, .pos .gte, .pos .lt,
   .pos .lte, .pos .between, .neg .equals, .neg .isIn, .neg .contains, .set, .notSet]

/-! ## Trees and the filter that runs -/

/-- 16 leaves over two members. -/
def leaves : List Filter :=
  ["a", "b"].flatMap fun member =>
    [Op.pos .equals, .neg .equals, .pos .gt, .set].flatMap fun op =>
      [Val.int 0, .int 1].map fun x => Filter.leaf member op [x]

/-- Every leaf, every negated leaf, and every pair under all and under any. -/
def trees : List Filter :=
  leaves ++ leaves.map .not
    ++ leaves.flatMap (fun f => leaves.map fun g => Filter.all [f, g])
    ++ leaves.flatMap (fun f => leaves.map fun g => Filter.any [f, g])

/-- Nine rows: each of two members is null, 0 or 1. -/
def rows : List Row :=
  [Val.null, .int 0, .int 1].flatMap fun a =>
    [Val.null, .int 0, .int 1].map fun b => fun member => if member == "a" then a else b

def pick : List Filter := [0, 5, 10, 15].filterMap fun i => leaves[i]?

/-- Every choice of tenant, policy, one lock, query and one plugin filter from four leaves. -/
def composed : List Composed :=
  pick.flatMap fun tenant => pick.flatMap fun policy => pick.flatMap fun lock =>
    pick.flatMap fun query => pick.map fun delta =>
      { tenant, policy, locks := [lock], required := [], query, deltas := [delta] }

/-! ## Row policies -/

def base : Rule := { name := none, channels := none, roles := none, attribute? := none, allow := .all }

def policyRules : List Rule :=
  [ base,
    { base with roles := some ["owner"], allow := .filter [.id] },
    { base with channels := some [.publicLink] },
    { base with name := some "nightly", channels := some [.server], allow := .filter [] },
    { base with attribute? := some ("team", ["a"]), allow := .filter [.attr "team"] },
    { base with channels := some [.user, .publicLink], allow := .none },
    { base with roles := some ["admin"], allow := .filter [.attr "region"] },
    { base with channels := some [.server] } ]

/-- No rules, each rule alone, and every ordered pair. -/
def policies : List (List Rule) :=
  [[]] ++ policyRules.map (fun r => [r])
    ++ policyRules.flatMap fun a => policyRules.map fun b => [a, b]

def principals : List Principal :=
  [ .user { id := "u1", roles := ["owner"], attrs := [] },
    .user { id := "", roles := ["owner"], attrs := [] },
    .user { id := "u2", roles := [], attrs := [] },
    .user { id := "u3", roles := ["admin"], attrs := [] },
    .user { id := "u4", roles := ["admin"], attrs := [("region", ["eu"])] },
    .user { id := "u5", roles := [], attrs := [("team", ["a", "b"])] },
    .user { id := "u6", roles := [], attrs := [("team", ["c"])] },
    .publicLink,
    .server "nightly",
    .server "other" ]

/-- `a` every row, `n` no row, or the position of the rule whose filter applies. -/
def outcomeChar : Outcome → Char
  | .all => 'a'
  | .none => 'n'
  | .filter rule => Char.ofNat (48 + rule)

/-! ## The document reducer -/

def docCommands : List Document.Cmd :=
  [.widgetAdd "a", .widgetAdd "b", .widgetRemove "a", .widgetRemove "b", .lockSet "x",
   .lockRemove "x", .metaSet "", .metaSet "T"]

/-- Every sequence of up to three commands, shortest first. -/
def docSequences : List (List Document.Cmd) :=
  [[]] ++ docCommands.map (fun a => [a])
    ++ docCommands.flatMap (fun a => docCommands.map fun b => [a, b])
    ++ docCommands.flatMap (fun a => docCommands.flatMap fun b => docCommands.map fun c => [a, b, c])

def startDoc : Document.Doc := { widgets := [], layout := [], lock := [], title := "Untitled" }

/-- The document after a sequence, and how many commands were refused. -/
def runDoc (cmds : List Document.Cmd) : String :=
  let (d, refused) := cmds.foldl (fun (d, n) c =>
    match Document.step d c with
    | some d' => (d', n)
    | none => (d, n + 1)) (startDoc, 0)
  s!"{",".intercalate d.widgets}|{",".intercalate d.layout}|{",".intercalate d.lock}|{d.title}|{refused}"

def bits (answers : List Bool) : String :=
  String.ofList (answers.map fun b => if b then '1' else '0')

def main : IO Unit := do
  let leafBits := ops.flatMap fun op =>
    world.flatMap fun v => operandLists.map fun xs => leaf op v xs
  IO.println (bits leafBits)
  IO.println (bits (trees.flatMap fun f => rows.map fun row => eval row f))
  IO.println (bits (composed.flatMap fun c => rows.map fun row => eval row (effective c)))
  IO.println (String.ofList (policies.flatMap fun rules => principals.map fun p => outcomeChar (bind rules p)))
  IO.println (";".intercalate (docSequences.map runDoc))
