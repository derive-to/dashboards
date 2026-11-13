import { principalTenant } from "../../types/viewer";
import { assertPlan, type PlanContext } from "../assert";
import type { EngineInput } from "../types";
import type { CustomSource, ReadContext } from "./request";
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

/** The viewer's tenant, as every request carries it. */
export function tenantOf(ask: Asking): Readonly<Record<string, string>> {
	return principalTenant(ask.input.principal);
}
