import type { Change, Placement, Tab } from "@derive-dashboards/core";

/** What a tile shows it is: new, edited or moved in this draft; or, previewing, different from current. */
export type Mark = "new" | "edited" | "moved" | "notInCurrent" | "changedSince";

/** A widget the draft removed, drawn where it was until publish, so the person sees what goes. */
export type Ghost = { widget: string; title: string; place: Placement };

/** The mark each changed widget carries, and the removed ones on this tab. */
export function marksOf(
	changes: readonly Change[],
	tab: Tab,
): { marks: ReadonlyMap<string, Mark>; ghosts: Ghost[] } {
	const marks = new Map<string, Mark>();
	const ghosts: Ghost[] = [];
	for (const change of changes) {
		if (change.kind === "widget.added") marks.set(change.widget, "new");
		else if (change.kind === "widget.edited" && marks.get(change.widget) !== "new")
			marks.set(change.widget, "edited");
		else if (change.kind === "widget.moved" && !marks.has(change.widget))
			marks.set(change.widget, "moved");
		else if (change.kind === "widget.removed" && change.place?.tab === tab.id)
			ghosts.push({ widget: change.widget, title: change.title, place: change.place });
	}
	return { marks, ghosts };
}

/**
 * The marks of an earlier version being previewed, against the current one: a widget the
 * current version does not have, or has differently.
 */
export function versionMarks(changes: readonly Change[]): ReadonlyMap<string, Mark> {
	const marks = new Map<string, Mark>();
	for (const change of changes) {
		if (change.kind === "widget.added") marks.set(change.widget, "notInCurrent");
		else if (change.kind === "widget.edited" || change.kind === "widget.moved")
			marks.set(change.widget, "changedSince");
	}
	return marks;
}
