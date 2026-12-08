import { parseMemberId } from "@derive-to/dashboards-core";
import type { BuilderState } from "./base";
import { moveMeasure } from "./entries";
import type { Meta } from "./labels";
import { addGroup, addMeasure, moveGroup, removeGroup, removeMeasure } from "./state";

// The changes a menu makes that the builder makes in more than one step: a number or a
// split replaced where it stands. Each is made of the builder's own changes, so its rules hold.

/**
 * The number `id` replaced by `member`, where it stood. One of another source starts the question
 * again on that source (`addMeasure`'s rule for a new source).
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

/** The measure just added moved to where `id` stood, and `id` taken out. */
function inPlace(meta: Meta, added: BuilderState, id: string, at: number): BuilderState {
	const fresh = added.query?.measures.at(-1)?.id;
	const removed = removeMeasure(meta, added, id);
	return fresh === undefined ? removed : moveMeasure(meta, removed, fresh, at);
}

/**
 * The split `id` replaced by a split by `member`, where it stood. Nothing changes where a split
 * already holds that field.
 */
export function replaceGroup(
	meta: Meta,
	state: BuilderState,
	id: string,
	member: string,
): BuilderState {
	const groups = state.query?.dimensions ?? [];
	const at = groups.findIndex((d) => d.id === id);
	if (at === -1) return addGroup(meta, state, member);
	// A field a split already holds, this one or another: two splits by one field are one split.
	if (groups.some((d) => d.member === member)) return state;
	const removed = removeGroup(meta, state, id);
	const added = addGroup(meta, removed, member);
	const fresh = added.query?.dimensions?.at(-1)?.id;
	return fresh === undefined ? added : moveGroup(meta, added, fresh, at);
}
