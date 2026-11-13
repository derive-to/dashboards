import type { Change, Placement, Tab } from "@derive-to/dashboards-core";

/** What a change of place did to a tile: moved it, resized it, or both. */
export type Arranged = "moved" | "resized" | "movedAndResized";

/**
 * Whether a tile went from one place to another by a move, a resize, or both: a move changes
 * its tab or its top left, a resize its width or height. This is the one place that rule lives.
 */
export function arranged(from: Placement | undefined, to: Placement | undefined): Arranged {
	if (from === undefined || to === undefined) return "moved";
	const moved = from.tab !== to.tab || from.at.x !== to.at.x || from.at.y !== to.at.y;
	const resized = from.at.w !== to.at.w || from.at.h !== to.at.h;
	return moved && resized ? "movedAndResized" : resized ? "resized" : "moved";
}

/** What a tile shows it is: new, edited, moved or resized in this draft; or, previewing, different from current. */
export type Mark = "new" | "edited" | Arranged | "notInCurrent" | "changedSince";

/** A widget the draft removed, drawn where it was until publish, so the person sees what goes. */
export type Ghost = { widget: string; title: string; place: Placement };

/** A move no edit named: room made for another change, counted and marked with that change. */
export const isShifted = (change: Change) =>
	change.kind === "widget.moved" && change.shifted === true;

/** The mark one change gives its widget, over any it already has; none for room made. */
function markOf(change: Change, marks: ReadonlyMap<string, Mark>): Mark | undefined {
	if (change.kind === "widget.added") return "new";
	if (change.kind === "widget.edited")
		return marks.get(change.widget) === "new" ? undefined : "edited";
	if (change.kind !== "widget.moved" || isShifted(change) || marks.has(change.widget))
		return undefined;
	return arranged(change.from, change.to);
}

/** The mark each changed widget carries, and the removed ones on this tab. */
export function marksOf(
	changes: readonly Change[],
	tab: Tab,
): { marks: ReadonlyMap<string, Mark>; ghosts: Ghost[] } {
	const marks = new Map<string, Mark>();
	const ghosts: Ghost[] = [];
	for (const change of changes) {
		if (change.kind === "widget.removed") {
			if (change.place?.tab === tab.id)
				ghosts.push({ widget: change.widget, title: change.title, place: change.place });
			continue;
		}
		const mark = markOf(change, marks);
		if (mark !== undefined && "widget" in change) marks.set(change.widget, mark);
	}
	return { marks, ghosts };
}

/**
 * A move that only made room: marked so, or the same size on the same tab, only lower or
 * higher. Between two versions there are no edits to say which tile a person moved, and a
 * push is what a resize or removal does to the tiles below it.
 */
function pushed(change: Change & { kind: "widget.moved" }): boolean {
	if (isShifted(change)) return true;
	const { from, to } = change;
	return (
		from !== undefined &&
		to !== undefined &&
		from.tab === to.tab &&
		from.at.x === to.at.x &&
		from.at.w === to.at.w &&
		from.at.h === to.at.h
	);
}

/**
 * The marks of an earlier version being previewed, against the current one: a widget the
 * current version does not have, or has differently.
 */
export function versionMarks(changes: readonly Change[]): ReadonlyMap<string, Mark> {
	const marks = new Map<string, Mark>();
	for (const change of changes) {
		if (change.kind === "widget.added") marks.set(change.widget, "notInCurrent");
		else if (change.kind === "widget.edited" || (change.kind === "widget.moved" && !pushed(change)))
			marks.set(change.widget, "changedSince");
	}
	return marks;
}
