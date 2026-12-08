import type { Grain } from "@derive-to/dashboards-core";
import type { BuilderState } from "../builder/base";
import { fieldIn, type Meta } from "../builder/labels";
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
 * Whether the model says a field is a category: it lists the field's values or names them,
 * tones them, buckets a number, or the field is yes or no. A field it says nothing of may be
 * an id, one bar for every row: the split menu offers it, a step here does not.
 */
function category(meta: Meta, member: string): boolean {
	const field = fieldIn(meta, member);
	if (field === undefined) return false;
	const listed = field.values !== undefined || field.labelled === true;
	const shaped = field.tones !== undefined || field.buckets !== undefined;
	return listed || shaped || field.type === "boolean";
}

/**
 * The steps a question can take: with no grain and dates, by the grain its range reads best
 * at (`grainFor`); with no split, by each of the first four fields worth a step: the host's
 * favourites (`first`), then the fields the model says are categories (`category`), of those
 * the builder offers to group by. At most five.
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
	// A field the host names twice is one step.
	const ordered = [
		...[...new Set(first)].filter((m) => fields.includes(m)),
		...fields.filter((m) => !first.includes(m) && category(meta, m)),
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
