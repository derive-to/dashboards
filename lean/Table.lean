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

def main : IO Unit := do
  let bits := ops.flatMap fun op =>
    world.flatMap fun v => operandLists.map fun xs => if leaf op v xs then '1' else '0'
  IO.println (String.ofList bits)
