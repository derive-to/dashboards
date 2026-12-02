import { type DrillCrumb, type DrillState, type NoteAt, noteKey } from "@derive-to/dashboards-core";
import { useTileNotes } from "../notes";
import { NoteEditor } from "./NoteEditor";
import { useNoteWriter } from "./write";

// The note of the point a drill was opened from: clicking a point of a chart over time opens its
// drill, and the point's note is there, under its value, to read, write or take away. It is in
// the drill's own sheet, never an overlay over it.

/** The time bucket a mark is of, by its grain and label: a period before's mark has none. */
function pointOf(crumb: DrillCrumb | undefined): NoteAt | undefined {
	if (crumb === undefined || crumb.previous === true) return undefined;
	const time = [crumb, ...(crumb.parts ?? [])].find(
		(c) => c.kind === "time" && c.grain !== undefined && typeof c.value === "string",
	);
	if (time?.grain === undefined || typeof time.value !== "string") return undefined;
	return { point: { grain: time.grain, bucket: time.value } };
}

/** The place a drill's note is at: a dashboard tile's mark, at its first step, of one time bucket. */
export function notePlaceOf(state: DrillState | undefined, path: readonly DrillCrumb[]) {
	if (state?.origin.kind !== "dashboard" || state.path.length !== 1) return;
	const at = pointOf(path[0]);
	return at === undefined ? undefined : { widgetId: state.origin.widgetId, at };
}

/** The note of the point the drill is of, when it is one of a chart over time and notes are on. */
export function PointNote({
	state,
	path,
}: {
	state: DrillState | undefined;
	path: readonly DrillCrumb[];
}) {
	const place = notePlaceOf(state, path);
	const notes = useTileNotes(place?.widgetId ?? "");
	const writer = useNoteWriter();
	if (place === undefined || notes === undefined) return null;
	const key = noteKey(place.widgetId, place.at);
	const note = notes.find((n) => noteKey(n.widgetId, n.at) === key);
	return (
		<div className="dd-drill-note">
			<NoteEditor key={key} place={place} note={note} writer={writer} />
		</div>
	);
}
