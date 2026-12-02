import { type Note, noteKey } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatPeriod } from "../format-time";
import { useTileNotes } from "../notes";
import { NoteEditor } from "./NoteEditor";
import { useNoteWriter } from "./write";

// The quiet lines under a tile: its own note, then its notes on spans of time, each dated. A
// point's note is on the chart's mark and in the drill of that point, not here. With notes off
// there is nothing; with nothing written, a writer sees Add note (shown on hover or focus).

const TILE = { tile: true } as const;

type RangeNote = Note & { at: { range: { from: string; to: string } } };
const isRange = (note: Note): note is RangeNote => "range" in note.at;

/** A tile's note and its range notes, read and, where the client can, written in place. */
export function TileNotes({ widgetId, timeZone }: { widgetId: string; timeZone?: string }) {
	const notes = useTileNotes(widgetId);
	const writer = useNoteWriter();
	const format = useDashboards();
	if (notes === undefined) return null;
	const tileKey = noteKey(widgetId, TILE);
	const own = notes.find((n) => noteKey(n.widgetId, n.at) === tileKey);
	const ranges = notes.filter((n): n is RangeNote => isRange(n));
	if (own === undefined && ranges.length === 0 && writer === undefined) return null;
	return (
		<div className="dd-tile-notes">
			<NoteEditor place={{ widgetId, at: TILE }} note={own} writer={writer} />
			{ranges.map((note) => (
				<NoteEditor
					key={note.id}
					place={{ widgetId, at: note.at }}
					note={note}
					writer={writer}
					adds={false}
					before={
						<span className="dd-note-when">{formatPeriod(note.at.range, format, timeZone)}</span>
					}
				/>
			))}
		</div>
	);
}
