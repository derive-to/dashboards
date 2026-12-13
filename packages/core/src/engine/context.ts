import { planAccess } from "./access";
import { check, spanOf } from "./checks";
import type { AccessPlan, AccessTerm } from "./plan";
import type { Pass, Reader, Store } from "./reader";
import type { EngineInput } from "./types";

/** One request: checked, its access bound for every source, and its store opened. */
export type Base = { input: EngineInput; plan: AccessPlan; store: Store; concurrent: boolean };

export function accessOf(input: EngineInput): AccessPlan {
	check(input);
	const locks = input.locks ?? [];
	const required = input.required ?? [];
	const access = { model: input.model, principal: input.principal, locks, required };
	return planAccess(access, input.query.source);
}

/** Checks the request, binds access for every source, and opens the reader's store. */
export function startBase(input: EngineInput, reader: Reader): Base {
	const plan = accessOf(input);
	return { input, plan, store: reader.open(input, plan), concurrent: reader.concurrent === true };
}

export function passFor(base: Base, query: EngineInput["query"]): Pass {
	const span = spanOf(base.input, query);
	const reads = base.store.reads(query, span);
	return { input: base.input, plan: base.plan, query, span, reads, concurrent: base.concurrent };
}

/**
 * Whether the principal may read a source: its bound policy, or every via parent's, is something
 * other than "none", or is "none" only because the viewer's lists are empty (that query runs and
 * reads no rows). A query on a source it cannot read reads nothing and says so.
 */
export function readable(plan: AccessPlan, source: string): boolean {
	const open = (t: AccessTerm) => t.kind !== "policy" || t.rule !== "none" || t.nothingYet === true;
	const terms = plan.refs[source]?.terms ?? [];
	return terms.every((t) => (t.kind === "policy_via" ? t.via.parent.terms.every(open) : open(t)));
}
