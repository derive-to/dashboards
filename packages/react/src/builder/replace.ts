import { parseMemberId } from "@derive-to/dashboards-core";
import { type BuilderState, withQuery } from "./base";
import { moveMeasure } from "./entries";
import type { Meta } from "./labels";
import { addGroup, addMeasure, cutGroup, moveGroup, removeGroup, removeMeasure } from "./state";

// The changes a menu makes that the builder makes in more than one step: a number or a
// split replaced where it stands. Each is made of the builder's own changes, so its rules hold.

/**
 * The number `id` replaced by `member`, where it stood. A filter of its own that the replaced
 * number had stays on the new one: it says which rows the number reads, and the menu changes what
 * is counted in them (its name, and every calc and ranking that read it, go with it, by
 * `removeMeasure`'s rule). One of another source starts the question again on that source
 * (`addMeasure`'s rule for a new source), where that filter has no rows to read.
 */
export function replaceMeasure(
	meta: Meta,
	state: BuilderState,
	id: string,
	member: string,
): BuilderState {
	const query = state.query;
	const at = query?.measures.findIndex((m) => m.id === id) ?? -1;
	if (query?.measures[at]?.measure === member) return state;
	const sameSource = parseMemberId(member)?.source === query?.source;
	if (at === -1 || !sameSource) return addMeasure(meta, state, member);
	return inPlace(meta, addMeasure(meta, state, member), id, at);
}

/** The measure just added moved to where `id` stood with `id`'s own filter, and `id` taken out. */
function inPlace(meta: Meta, added: BuilderState, id: string, at: number): BuilderState {
	const fresh = added.query?.measures.at(-1)?.id;
	const slice = added.query?.measures.find((m) => m.id === id)?.filter;
	const removed = removeMeasure(meta, added, id);
	if (fresh === undefined) return removed;
	const placed = moveMeasure(meta, removed, fresh, at);
	const query = placed.query;
	if (query === undefined || slice === undefined) return placed;
	const measures = query.measures.map((m) => (m.id === fresh ? { ...m, filter: slice } : m));
	return withQuery(meta, placed, { ...query, measures });
}

/** A split as the builder stores one. */
type Split = NonNullable<NonNullable<BuilderState["query"]>["dimensions"]>[number];

/** A split's cut: its top N, how it ranks, and whether the rest show as Other. */
const cutOf = (d: Split) => ({
	other: d.other === true,
	...(d.limit === undefined ? {} : { limit: d.limit }),
	...(d.rankBy === undefined ? {} : { rankBy: d.rankBy }),
});

/**
 * The split `fresh`, just added, given the cut of `was`, the split it stands in for; Other goes
 * back to the split among `groups` that showed it. A split added is given the builder's top N and
 * takes Other from the rest (`addGroup`): right for one more split, wrong for one in place of
 * another.
 */
function cutAs(
	meta: Meta,
	state: BuilderState,
	fresh: string,
	from: { was: Split; groups: readonly Split[] },
): BuilderState {
	const placed = cutGroup(meta, state, fresh, cutOf(from.was));
	const holder = from.groups.find((d) => d.other === true && d.id !== from.was.id)?.id;
	return holder === undefined ? placed : cutGroup(meta, placed, holder, { other: true });
}

/**
 * The split `id` replaced by a split by `member`, where it stood and with its cut: its top N, how
 * it ranks, and whether the rest show as Other. Every other split stays as it was, the one that
 * shows Other among them. Nothing changes where a split already holds that field.
 */
export function replaceGroup(
	meta: Meta,
	state: BuilderState,
	id: string,
	member: string,
): BuilderState {
	const groups = state.query?.dimensions ?? [];
	const at = groups.findIndex((d) => d.id === id);
	const was = groups[at];
	if (was === undefined) return addGroup(meta, state, member);
	// A field a split already holds, this one or another: two splits by one field are one split.
	if (groups.some((d) => d.member === member)) return state;
	const added = addGroup(meta, removeGroup(meta, state, id), member);
	const fresh = added.query?.dimensions?.at(-1)?.id;
	if (fresh === undefined) return added;
	return cutAs(meta, moveGroup(meta, added, fresh, at), fresh, { was, groups });
}
