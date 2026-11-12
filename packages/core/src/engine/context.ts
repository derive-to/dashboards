import type { ReadSession } from "../types/source";
import { planAccess } from "./access";
import type { PlanContext } from "./assert";
import type { Build } from "./build";
import { check, spanOf } from "./checks";
import type { Dialect } from "./dialect";
import { relationBody } from "./filter";
import type { Pass } from "./levels";
import { prepare } from "./statement";
import type { EngineInput } from "./types";

export type Base = Omit<Pass, "query" | "span" | "p">;

/** Checks the request, binds access for every source, and starts an empty statement build. */
export function startBase(input: EngineInput, session: ReadSession, dialect: Dialect): Base {
	check(input);
	const locks = input.locks ?? [];
	const required = input.required ?? [];
	const access = { model: input.model, principal: input.principal, locks, required };
	const b: Build = {
		model: input.model,
		dialect,
		calendar: input.calendar,
		plan: planAccess(access, input.query.source),
		relations: new Map(),
		building: new Set(),
		terms: relationBody,
	};
	const ctx: PlanContext = {
		principal: input.principal,
		expectedLocks: locks,
		expectedRequired: required,
	};
	return { b, session, input, ctx };
}

export function passFor(base: Base, query: EngineInput["query"]): Pass {
	const span = spanOf(base.input, query);
	return { ...base, query, span, p: prepare(base.b, query, span) };
}
