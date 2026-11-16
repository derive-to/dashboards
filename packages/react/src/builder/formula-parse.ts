import type { EntryId, StoredFormulaNode } from "@derive-to/dashboards-core";

/** A name a formula may use, and the entry (measure or calc) it reads. */
export type FormulaName = { label: string; id: EntryId };

/** What went wrong, and where: `at` is the 1-based character it was found at. */
export type FormulaProblem =
	| { kind: "empty" }
	| { kind: "expected"; at: number }
	| { kind: "unknown"; at: number; text: string }
	| { kind: "unclosed"; at: number }
	| { kind: "unopened"; at: number };

export type Parsed =
	| { ok: true; formula: StoredFormulaNode; uses: EntryId[] }
	| { ok: false; problem: FormulaProblem };

type Binary = "+" | "-" | "*" | "/";
type Failed = Error & { problem: FormulaProblem };
/** An error that carries the problem, so the reader can stop where it found it. */
const fail = (problem: FormulaProblem): Failed =>
	Object.assign(new Error(problem.kind), { problem });
const isFailed = (error: unknown): error is Failed => error instanceof Error && "problem" in error;

/** One pass over a formula's text: `at` is where it has read to. */
class Reader {
	at = 0;
	readonly uses = new Set<EntryId>();
	constructor(
		readonly text: string,
		readonly names: readonly FormulaName[],
	) {}

	peek(): string | undefined {
		while (this.text[this.at] === " ") this.at += 1;
		return this.text[this.at];
	}

	sum(): StoredFormulaNode {
		return this.chain(["+", "-"], () => this.product());
	}

	product(): StoredFormulaNode {
		return this.chain(["*", "/"], () => this.factor());
	}

	chain(ops: readonly Binary[], next: () => StoredFormulaNode): StoredFormulaNode {
		let left = next();
		for (let op = this.opAt(ops); op !== undefined; op = this.opAt(ops)) {
			this.at += 1;
			left = { op, args: [left, next()] };
		}
		return left;
	}

	/** The operator next in the text, when it is one of `ops`. */
	opAt(ops: readonly Binary[]): Binary | undefined {
		const c = this.peek();
		return ops.find((o) => o === c);
	}

	factor(): StoredFormulaNode {
		const c = this.peek();
		const at = this.at + 1;
		if (c === undefined) throw fail({ kind: "expected", at });
		if (c === "-") {
			this.at += 1;
			return { op: "-", args: [{ lit: 0 }, this.factor()] };
		}
		if (c === "(") return this.bracketed(at);
		if (this.text.slice(this.at, this.at + 4).toLowerCase() === "abs(") {
			this.at += 3;
			return { op: "abs", args: [this.bracketed(this.at + 1)] };
		}
		return this.atom(c, at);
	}

	/** A number or a name; anything else is a problem at `at`. */
	atom(c: string, at: number): StoredFormulaNode {
		const rest = this.text.slice(this.at);
		const number = /^\d+(\.\d+)?/u.exec(rest);
		if (number !== null) {
			this.at += number[0].length;
			return { lit: Number(number[0]) };
		}
		const hit = this.names.find((n) => rest.toLowerCase().startsWith(n.label.toLowerCase()));
		if (hit !== undefined) {
			this.at += hit.label.length;
			this.uses.add(hit.id);
			return { ref: hit.id };
		}
		if (c === ")") throw fail({ kind: "unopened", at });
		const word = /^[^+\-*/()]+/u.exec(rest)?.[0].trim() ?? c;
		throw fail({ kind: "unknown", at, text: word });
	}

	bracketed(at: number): StoredFormulaNode {
		this.at += 1;
		const inside = this.sum();
		if (this.peek() !== ")") throw fail({ kind: "unclosed", at });
		this.at += 1;
		return inside;
	}
}

/**
 * Reads a formula as people write it: the widget's measure and calc names, numbers, + - * /,
 * brackets and abs(…). Names match without case, the longest first, so "Hours logged" wins over
 * "Hours". Precedence is the usual one; a leading minus is 0 minus the value.
 */
export function parseFormula(text: string, names: readonly FormulaName[]): Parsed {
	if (text.trim() === "") return { ok: false, problem: { kind: "empty" } };
	const sorted = names.toSorted((a, b) => b.label.length - a.label.length);
	const r = new Reader(text, sorted);
	try {
		const formula = r.sum();
		const next = r.peek();
		if (next === ")") throw fail({ kind: "unopened", at: r.at + 1 });
		if (next !== undefined) throw fail({ kind: "expected", at: r.at + 1 });
		return { ok: true, formula, uses: [...r.uses] };
	} catch (error) {
		if (isFailed(error)) return { ok: false, problem: error.problem };
		throw error;
	}
}
