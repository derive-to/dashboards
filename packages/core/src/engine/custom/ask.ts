import { EngineError } from "../../error/refusal";
import { tenantEntry } from "../../model/defaults";
import { principalTenant } from "../../types/viewer";
import { assertPlan, type PlanContext } from "../assert";
import type { EngineInput } from "../types";
import type { CustomSource, GroupedRead, HostRows, ReadContext } from "./request";
import type { Binding } from "./seen";

/** One request to a custom source: its binding, and the plan check every call runs first. */
export type Asking = {
	source: CustomSource;
	context: ReadContext;
	input: EngineInput;
	at: Binding;
	ctx: PlanContext;
};

/** Checks the plan for every source the request reaches, as a SQL statement's relations. */
export function checked(ask: Asking): void {
	assertPlan(ask.at.plan, ask.input.model, ask.ctx, [...ask.at.touched]);
}

/** The viewer's tenant by the model's tenant keys, as every request carries it; `{}` with none. */
export function tenantOf(ask: Pick<Asking, "input">): Readonly<Record<string, string>> {
	const values = principalTenant(ask.input.principal);
	return Object.fromEntries(
		(ask.input.model.tenant?.keys ?? []).map((k) => [k, tenantEntry(values, k) ?? ""]),
	);
}

/** What a host answered, shown in a refusal: a forgotten `return` is `undefined`. */
function shown(answered: unknown): string {
	if (Array.isArray(answered)) return "a list with a row that is not a list";
	if (typeof answered === "object" && answered !== null) return "an object";
	return typeof answered === "string" ? JSON.stringify(answered) : String(answered);
}

/** A list whose every row is a list: the rows' cells are checked as they decode. */
const isRows = (answered: unknown): answered is HostRows =>
	Array.isArray(answered) && answered.every((row) => Array.isArray(row));

/** A host's answer to a `what` read of `source`, refused when it is not a list of rows. */
export function listed(answered: unknown, source: string, what: string): HostRows {
	if (isRows(answered)) return answered;
	throw new EngineError(
		"ANSWER_INVALID",
		`The custom source answered a ${what} of "${source}" with ${shown(answered)}, not a list of rows.`,
	);
}

/** One grouped read, after the plan check, its answer a list of rows. */
export async function answer(ask: Asking, request: GroupedRead): Promise<HostRows> {
	checked(ask);
	const answered: unknown = await ask.source.answer(request, ask.context);
	return listed(answered, request.source.name, "grouped read");
}
