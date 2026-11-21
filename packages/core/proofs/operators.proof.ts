import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Op } from "../src/index";
import { leaf } from "../src/oracle/logic";
import { NEGATION_OF, NEGATIVE_OPS, POSITIVE_OPS } from "../src/query/filter";
import { type Sym, startSolver } from "./solver";

/**
 * Machine-checked theorems about the filter operators, for every possible value. Each one
 * hands the real operator definitions to an SMT solver and asks it for a counterexample.
 * "proven" means none exists.
 */
type Solver = Awaited<ReturnType<typeof startSolver>>;
let s: Solver;
let v: Sym;
let x: Sym;
let y: Sym;

beforeAll(async () => {
	s = await startSolver();
	[v, x, y] = [s.sym("v"), s.sym("x"), s.sym("y")];
});
afterAll(() => {
	s.stop();
});

const is = (op: Op, value: Sym, ...operands: Sym[]) => leaf(s.logic, op, value, operands);
const operandLists = () => [[], [x], [x, y]];

describe("the solver is not a rubber stamp", () => {
	it("refutes a false claim with a counterexample", async () => {
		expect(await s.prove(is("gt", v, x))).toMatch(/^sat: /u);
		expect(await s.prove(s.iff(is("gte", v, x), is("gt", v, x)))).toMatch(/^sat: /u);
	});
});

describe("theorems: null", () => {
	it("a null value matches no positive operator, whatever the operands", async () => {
		for (const op of POSITIVE_OPS) {
			for (const xs of operandLists()) {
				expect(await s.prove(s.implies(v.isNull, s.logic.not(is(op, v, ...xs))))).toBe("proven");
			}
		}
	});

	it("a null value matches every negative operator", async () => {
		for (const op of NEGATIVE_OPS) {
			for (const xs of operandLists()) {
				expect(await s.prove(s.implies(v.isNull, is(op, v, ...xs)))).toBe("proven");
			}
		}
	});

	it("a null operand matches no positive operator", async () => {
		for (const op of POSITIVE_OPS) {
			expect(await s.prove(s.implies(x.isNull, s.logic.not(is(op, v, x))))).toBe("proven");
		}
		const eitherNull = s.logic.or(x.isNull, y.isNull);
		expect(await s.prove(s.implies(eitherNull, s.logic.not(is("between", v, x, y))))).toBe(
			"proven",
		);
	});

	it("set is exactly not notSet", async () => {
		expect(await s.prove(s.iff(is("set", v), s.logic.not(is("notSet", v))))).toBe("proven");
	});
});

describe("theorems: negation and lists", () => {
	it("each negative operator is exactly NOT of its positive", async () => {
		for (const op of NEGATIVE_OPS) {
			for (const xs of operandLists()) {
				const claim = s.iff(is(op, v, ...xs), s.logic.not(is(NEGATION_OF[op], v, ...xs)));
				expect(await s.prove(claim)).toBe("proven");
			}
		}
	});

	it("in [x, y] is equals x or equals y, and in [] never matches", async () => {
		const either = s.logic.or(is("equals", v, x), is("equals", v, y));
		expect(await s.prove(s.iff(is("in", v, x, y), either))).toBe("proven");
		expect(await s.prove(s.logic.not(is("in", v)))).toBe("proven");
	});
});

describe("theorems: order", () => {
	it("for two comparable values exactly one of lt, equals, gt holds", async () => {
		const [lt, eq, gt] = [is("lt", v, x), is("equals", v, x), is("gt", v, x)];
		const one = s.logic.or(lt, s.logic.or(eq, gt));
		const notTwo = s.logic.not(
			s.logic.or(s.logic.and(lt, eq), s.logic.or(s.logic.and(lt, gt), s.logic.and(eq, gt))),
		);
		expect(await s.prove(s.implies(s.comparable(v, x), s.logic.and(one, notTwo)))).toBe("proven");
	});

	it("gte is lt-or-equal's mirror: gte is gt or equals, lte is lt or equals", async () => {
		const gte = s.logic.or(is("gt", v, x), is("equals", v, x));
		const lte = s.logic.or(is("lt", v, x), is("equals", v, x));
		expect(await s.prove(s.iff(is("gte", v, x), gte))).toBe("proven");
		expect(await s.prove(s.iff(is("lte", v, x), lte))).toBe("proven");
	});

	it("lt is transitive", async () => {
		const chain = s.logic.and(is("lt", v, x), is("lt", x, y));
		expect(await s.prove(s.implies(chain, is("lt", v, y)))).toBe("proven");
	});

	it("between includes both ends, is empty when the ends are reversed, and is equals when they meet", async () => {
		const ends = s.logic.and(is("gte", v, x), is("lte", v, y));
		expect(await s.prove(s.iff(is("between", v, x, y), ends))).toBe("proven");
		expect(await s.prove(s.implies(is("gt", x, y), s.logic.not(is("between", v, x, y))))).toBe(
			"proven",
		);
		expect(await s.prove(s.iff(is("between", v, x, x), is("equals", v, x)))).toBe("proven");
	});

	it("values of different types never compare", async () => {
		const different = s.logic.not(v.type.eq(x.type));
		for (const op of POSITIVE_OPS) {
			expect(await s.prove(s.implies(different, s.logic.not(is(op, v, x))))).toBe("proven");
		}
	});
});
