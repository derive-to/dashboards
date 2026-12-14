import type { WireQuery } from "../query/types";
import type { Span } from "../time/range";
import type { ReadSession } from "../types/source";
import type { PlanContext } from "./assert";
import type { Build } from "./build";
import type { Dialect } from "./dialect";
import { relationBody } from "./filter";
import type { Seen } from "./nan";
import type { AccessPlan } from "./plan";
import type { Prepared } from "./statement";
import type { EngineInput } from "./types";

/** One query read by the SQL reader: its build, session, request and prepared statement parts. */
export type SqlPass = {
	b: Build;
	session: ReadSession;
	input: EngineInput;
	ctx: PlanContext;
	query: WireQuery;
	span: Span | undefined;
	p: Prepared;
	/** Whether a statement of this request met a stored exact value that is no operand. */
	seen: Seen;
};

/** What every statement of one request shares: the build its relations accumulate in. */
export type SqlBase = Omit<SqlPass, "query" | "span" | "p">;

/** One request's statement build, empty, and what the plan check is told. */
export function sqlBase(
	input: EngineInput,
	plan: AccessPlan,
	{ session, seen }: Pick<SqlBase, "session" | "seen">,
	dialect: Dialect,
): SqlBase {
	const b: Build = {
		model: input.model,
		dialect,
		calendar: input.calendar,
		plan,
		relations: new Map(),
		building: new Set(),
		sources: new Set(),
		terms: relationBody,
	};
	const ctx: PlanContext = {
		principal: input.principal,
		expectedLocks: input.locks ?? [],
		expectedRequired: input.required ?? [],
	};
	return { b, session, input, ctx, seen };
}
