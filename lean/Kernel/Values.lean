/-!
# Values and filter operators

The model of one filter leaf. It mirrors `packages/core/src/oracle/logic.ts`: the same
operators, built from the same few primitives. `Table.lean` prints this model's answer for
every case in a small world, and the TypeScript oracle must give the same answers.
-/
namespace Kernel

/-- A cell value. -/
inductive Val where
  | null
  | int (n : Int)
  | str (s : String)
  | bool (b : Bool)
  deriving DecidableEq, Repr

def Val.isNull : Val → Bool
  | .null => true
  | _ => false

/-- Equal: only for two non-null values of one type. -/
def eqV : Val → Val → Bool
  | .int a, .int b => a == b
  | .str a, .str b => a == b
  | .bool a, .bool b => a == b
  | _, _ => false

/-- Less than: numbers by value, text by code point, false before true. -/
def ltV : Val → Val → Bool
  | .int a, .int b => decide (a < b)
  | .str a, .str b => decide (a < b)
  | .bool a, .bool b => !a && b
  | _, _ => false

def isPrefix : List Char → List Char → Bool
  | [], _ => true
  | _ :: _, [] => false
  | p :: ps, c :: cs => p == c && isPrefix ps cs

def isInfix (part : List Char) : List Char → Bool
  | [] => isPrefix part []
  | c :: cs => isPrefix part (c :: cs) || isInfix part cs

def containsV : Val → Val → Bool
  | .str text, .str part => isInfix part.toList text.toList
  | _, _ => false

def startsWithV : Val → Val → Bool
  | .str text, .str part => isPrefix part.toList text.toList
  | _, _ => false

/-- The positive operators. Each negative operator is NOT of one of these. -/
inductive PosOp where
  | equals | isIn | contains | startsWith | gt | gte | lt | lte | between
  deriving DecidableEq, Repr

inductive Op where
  | pos (p : PosOp)
  | neg (p : PosOp)
  | set
  | notSet
  deriving DecidableEq, Repr

/-- Applies a test to the first operand. A missing operand is no match. -/
def first (xs : List Val) (test : Val → Bool) : Bool :=
  match xs with
  | [] => false
  | x :: _ => test x

def gte (v : Val) (xs : List Val) : Bool := first xs fun x => ltV x v || eqV v x
def lte (v : Val) (xs : List Val) : Bool := first xs fun x => ltV v x || eqV v x

def positive : PosOp → Val → List Val → Bool
  | .equals, v, xs => first xs (eqV v)
  | .isIn, v, xs => xs.any (eqV v)
  | .contains, v, xs => first xs (containsV v)
  | .startsWith, v, xs => first xs (startsWithV v)
  | .gt, v, xs => first xs fun x => ltV x v
  | .gte, v, xs => gte v xs
  | .lt, v, xs => first xs fun x => ltV v x
  | .lte, v, xs => lte v xs
  | .between, v, xs => gte v (xs.take 1) && lte v ((xs.drop 1).take 1)

/-- The meaning of one filter leaf. Always true or false, never unknown. -/
def leaf : Op → Val → List Val → Bool
  | .set, v, _ => !v.isNull
  | .notSet, v, _ => v.isNull
  | .pos p, v, xs => !v.isNull && positive p v xs
  | .neg p, v, xs => !(!v.isNull && positive p v xs)

/-! ## Theorems about a leaf -/

/-- A negative operator is exactly NOT of its positive. -/
theorem neg_is_not (p : PosOp) (v : Val) (xs : List Val) :
    leaf (.neg p) v xs = !leaf (.pos p) v xs := rfl

/-- Null matches no positive operator. -/
theorem null_matches_no_positive (p : PosOp) (xs : List Val) :
    leaf (.pos p) .null xs = false := by
  simp [leaf, Val.isNull]

/-- Null matches every negative operator. -/
theorem null_matches_every_negative (p : PosOp) (xs : List Val) :
    leaf (.neg p) .null xs = true := by
  simp [leaf, Val.isNull]

/-- Nothing equals null, and null equals nothing. -/
theorem eqV_null_right (v : Val) : eqV v .null = false := by
  cases v <;> rfl

theorem ltV_null_right (v : Val) : ltV v .null = false := by
  cases v <;> rfl

theorem ltV_null_left (v : Val) : ltV .null v = false := by
  cases v <;> rfl

/-- A null operand matches no single-operand comparison. -/
theorem null_operand_never_equals (v : Val) (rest : List Val) :
    leaf (.pos .equals) v (.null :: rest) = false := by
  simp [leaf, positive, first, eqV_null_right]

/-- `in` is `equals` against any one operand. -/
theorem in_is_any_equals (v : Val) (xs : List Val) :
    leaf (.pos .isIn) v xs = xs.any (fun x => leaf (.pos .equals) v [x]) := by
  cases h : v.isNull <;> simp [leaf, positive, first, h]

/-- `in` with no operands never matches. -/
theorem in_empty_never_matches (v : Val) : leaf (.pos .isIn) v [] = false := by
  simp [leaf, positive]

/-- `between` is `gte` the first operand and `lte` the second. -/
theorem between_is_both_ends (v lo hi : Val) :
    leaf (.pos .between) v [lo, hi]
      = (leaf (.pos .gte) v [lo] && leaf (.pos .lte) v [hi]) := by
  cases h : v.isNull <;> simp [leaf, positive, gte, lte, first, h]

end Kernel
