import type { Grain } from "@derive-to/dashboards-core";
import type { BuilderState } from "../builder/base";
import type { Meta } from "../builder/labels";
import { fieldOptions } from "../builder/options";
import { grainFor } from "../builder/ranges";
import { addGroup, setTime } from "../builder/state";

// "Break it down": one more step a question can take, a press away. Each is the change the
// matching entry of the sentence's menus makes, so a step taken is a question the person could
// have asked through the sentence.

/** One step: by a grain over time, or split by a field. */
export type Breakdown = { kind: "grain"; grain: Grain } | { kind: "split"; member: string };

/** The most steps offered. */
const MOST = 5;
/** The most fields offered to split by. */
const FIELDS = 4;

/**
 * The steps a question can take: with no grain and dates, by the grain its range reads best
 * at (`grainFor`); with no split, by each of the first four fields the builder offers to group
 * by, the host's favourites (`first`) leading. At most five.
 */
export function breakdownsFor(
	state: BuilderState,
	meta: Meta,
	first: readonly string[] = [],
): Breakdown[] {
	const query = state.query;
	if (query === undefined) return [];
	const time = query.time;
	const grain: Breakdown[] =
		time === undefined || time.grain !== undefined
			? []
			: [{ kind: "grain", grain: grainFor(time.range) }];
	if ((query.dimensions ?? []).length > 0) return grain;
	const fields = fieldOptions(meta, query.source, "group").map((o) => o.id);
	const ordered = [
		...first.filter((m) => fields.includes(m)),
		...fields.filter((m) => !first.includes(m)),
	];
	const splits = ordered.slice(0, FIELDS).map((member): Breakdown => ({ kind: "split", member }));
	return [...grain, ...splits].slice(0, MOST);
}

/** A step taken: the state the matching menu entry would give. */
export function takeBreakdown(meta: Meta, state: BuilderState, step: Breakdown): BuilderState {
	return step.kind === "grain"
		? setTime(meta, state, { grain: step.grain })
		: addGroup(meta, state, step.member);
}
