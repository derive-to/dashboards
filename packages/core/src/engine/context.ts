import type { Span } from "../time/range";
import { planAccess } from "./access";
import { check, spanOf } from "./checks";
import type { AccessPlan } from "./plan";
import type { Pass, Reader, Reads, Store } from "./reader";
import type { EngineInput } from "./types";

/** One request: checked, its access bound for every source, and its store opened. */
export type Base = { input: EngineInput; plan: AccessPlan; store: Store; concurrent: boolean };

/** Checks the request, binds access for every source, and opens the reader's store. */
export function startBase(input: EngineInput, reader: Reader): Base {
	check(input);
	const locks = input.locks ?? [];
	const required = input.required ?? [];
	const access = { model: input.model, principal: input.principal, locks, required };
	const plan = planAccess(access, input.query.source);
	return { input, plan, store: reader.open(input, plan), concurrent: reader.concurrent === true };
}

/** A query's pass: its span, and its reads from the store unless `given` (`Store.pair`). */
export function passFor(
	base: Base,
	query: EngineInput["query"],
	given?: { span: Span | undefined; reads: Reads },
): Pass {
	const span = given === undefined ? spanOf(base.input, query) : given.span;
	const reads = given?.reads ?? base.store.reads(query, span);
	return { input: base.input, plan: base.plan, query, span, reads, concurrent: base.concurrent };
}

/**
 * Whether the principal can read any row of a source: its bound policy, or every via parent's,
 * is something other than "none". A query on a source it cannot read reads nothing.
 */
export function readable(plan: AccessPlan, source: string): boolean {
	const terms = plan.refs[source]?.terms ?? [];
	return terms.every((t) => {
		if (t.kind === "policy") return t.rule !== "none";
		if (t.kind === "policy_via")
			return t.via.parent.terms.every((p) => p.kind !== "policy" || p.rule !== "none");
		return true;
	});
}
