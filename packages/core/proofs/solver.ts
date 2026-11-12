import { type Arith, type Bool, init } from "z3-solver";
import type { Logic } from "../src/oracle/logic";

type B = Bool;

/** A cell value the solver knows nothing about: maybe null, of some type, with some rank. */
export type Sym = { isNull: B; type: Arith; rank: Arith };

/**
 * Starts the solver and builds the symbolic instance of `Logic`. The operator definitions in
 * src/oracle/logic.ts run on it unchanged, so a theorem proven here is about the code that
 * ships, for EVERY value, not for a sample.
 *
 * The instance follows the same contract as the oracle's: `eq` and `lt` are false when a
 * side is null or the types differ. Text search is an unknown relation, so anything proven
 * about `contains` and `startsWith` holds whatever text search does.
 */
export async function startSolver() {
	const z3 = await init();
	const Z = z3.Context("main");
	const text = (name: string) =>
		Z.Function.declare(name, Z.Int.sort(), Z.Int.sort(), Z.Bool.sort());
	const contains = text("contains");
	const startsWith = text("startsWith");
	const comparable = (a: Sym, b: Sym) => Z.And(Z.Not(a.isNull), Z.Not(b.isNull), a.type.eq(b.type));

	const logic: Logic<B, Sym> = {
		yes: Z.Bool.val(true),
		no: Z.Bool.val(false),
		and: (a, b) => Z.And(a, b),
		or: (a, b) => Z.Or(a, b),
		not: (a) => Z.Not(a),
		isNull: (v) => v.isNull,
		eq: (a, b) => Z.And(comparable(a, b), a.rank.eq(b.rank)),
		lt: (a, b) => Z.And(comparable(a, b), a.rank.lt(b.rank)),
		contains: (a, b) => Z.And(comparable(a, b), contains.call(a.rank, b.rank)),
		startsWith: (a, b) => Z.And(comparable(a, b), startsWith.call(a.rank, b.rank)),
	};

	const sym = (name: string): Sym => ({
		isNull: Z.Bool.const(`${name}.null`),
		type: Z.Int.const(`${name}.type`),
		rank: Z.Int.const(`${name}.rank`),
	});

	/** Proves `claim` for every value: asks for a counterexample and expects none to exist. */
	/** "proven", or the solver's answer and a counterexample. */
	const prove = async (claim: B): Promise<string> => {
		const solver = new Z.Solver();
		solver.add(Z.Not(claim));
		const answer = await solver.check();
		return answer === "unsat" ? "proven" : `${answer}: ${solver.model().sexpr()}`;
	};

	return {
		logic,
		sym,
		prove,
		implies: (a: B, b: B): B => Z.Implies(a, b),
		iff: (a: B, b: B): B => Z.Eq(a, b),
		comparable,
		stop: () => {
			const threads = z3.em as { PThread: { terminateAllThreads: () => void } };
			threads.PThread.terminateAllThreads();
		},
	};
}
