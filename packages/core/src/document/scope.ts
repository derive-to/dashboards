import { type Outcome, ok, refuse } from "./outcome";
import type { CommandBody, Doc, Scope } from "./types";

type ScopeCommand = Extract<CommandBody, { type: `scope.${string}` | `lock.${string}` }>;

/** An optional part of the scope after an edit: kept when not named, taken out when null. */
function part<K extends "dateRange" | "timezone">(
	scope: Scope,
	key: K,
	to: Scope[K] | null | undefined,
): Partial<Scope> {
	const value = to === undefined ? scope[key] : to;
	return value === undefined || value === null ? {} : { [key]: value };
}

/** Sets the filter of each source named, the dates and the zone; what is not named stays. */
function setScope(doc: Doc, c: Extract<ScopeCommand, { type: "scope.set" }>): Outcome {
	const { dateRange: _range, timezone: _zone, bySource, ...rest } = doc.scope;
	const filters = Object.entries({ ...bySource, ...c.bySource }).flatMap(([source, filter]) =>
		filter === null ? [] : [[source, filter] as const],
	);
	const scope: Scope = {
		...rest,
		bySource: Object.fromEntries(filters),
		...part(doc.scope, "dateRange", c.dateRange),
		...part(doc.scope, "timezone", c.timezone),
	};
	return ok({ ...doc, scope });
}

/** A lock entry with an existing id replaces it in place; a new id is added at the end. */
function setLock(doc: Doc, c: Extract<ScopeCommand, { type: "lock.set" }>): Outcome {
	const lock = doc.scope.lock ?? [];
	const exists = lock.some((entry) => entry.id === c.entry.id);
	const next = exists
		? lock.map((entry) => (entry.id === c.entry.id ? c.entry : entry))
		: [...lock, c.entry];
	return ok({ ...doc, scope: { ...doc.scope, lock: next } });
}

function removeLock(doc: Doc, id: string): Outcome {
	const lock = doc.scope.lock ?? [];
	if (!lock.some((entry) => entry.id === id)) {
		return refuse("LOCK_UNKNOWN", `There is no lock entry "${id}".`);
	}
	return ok({ ...doc, scope: { ...doc.scope, lock: lock.filter((entry) => entry.id !== id) } });
}

/** Applies one command to what every tile is narrowed by: the dashboard's own scope, or its lock. */
export function reduceScope(doc: Doc, command: ScopeCommand): Outcome {
	switch (command.type) {
		case "scope.set":
			return setScope(doc, command);
		case "lock.set":
			return setLock(doc, command);
		case "lock.remove":
			return removeLock(doc, command.id);
	}
}

export const isScopeCommand = (c: CommandBody): c is ScopeCommand =>
	c.type.startsWith("scope.") || c.type.startsWith("lock.");
