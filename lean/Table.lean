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

def bits (answers : List Bool) : String :=
  String.ofList (answers.map fun b => if b then '1' else '0')

def main : IO Unit := do
  let leafBits := ops.flatMap fun op =>
    world.flatMap fun v => operandLists.map fun xs => leaf op v xs
  IO.println (bits leafBits)
  IO.println (bits (trees.flatMap fun f => rows.map fun row => eval row f))
  IO.println (bits (composed.flatMap fun c => rows.map fun row => eval row (effective c)))
