import { type Note, noteKey } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { formatSpan } from "../format-time";
import { useTileNotes } from "../notes";
import { Input } from "../primitives";
import { NoteEditor } from "./NoteEditor";
import { type NoteWriter, useNoteWriter } from "./write";

// The quiet lines under a tile: its own note, then its notes on spans of time, each dated. A
// point's note is on the chart's mark and in the drill of that point, not here. With notes off
// there is nothing; with nothing written, a writer sees Add note (shown on hover or focus), and
// under a chart over time, Note a span: two days, then the note on the days between them.

const TILE = { tile: true } as const;

type RangeNote = Note & { at: { range: { from: string; to: string } } };
const isRange = (note: Note): note is RangeNote => "range" in note.at;

const DAY_MS = 86_400_000;
/** The day after a date (YYYY-MM-DD): a span's end, which it does not include. */
const dayAfter = (day: string) =>
	new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/** Picks the first and last day of a new span note, then writes it like any other note. */
function SpanAdder({
	widgetId,
	writer,
	ranges,
}: {
	widgetId: string;
	writer: NoteWriter;
	ranges: readonly RangeNote[];
}) {
	const { messages } = useDashboards();
	const [days, setDays] = useState<{ from: string; to: string }>();
	if (days === undefined)
		return (
			<button
				type="button"
				className="dd-button dd-quiet dd-note-add"
				onClick={() => {
					setDays({ from: "", to: "" });
				}}
			>
				{messages.noteSpan}
			</button>
		);
	const both = days.from !== "" && days.to !== "";
	const picked = both && days.from <= days.to;
	// The span picked, its last day kept whole; none until both days are picked in order.
	const range = picked ? { from: days.from, to: dayAfter(days.to) } : undefined;
	// A span that already has a note opens that note, to change it.
	const existing =
		range === undefined
			? undefined
			: ranges.find((n) => n.at.range.from === range.from && n.at.range.to === range.to);
	return (
		<div className="dd-note-span">
			<label>
				{messages.noteSpanFrom}
				<Input
					type="date"
					className="dd-search"
					value={days.from}
					onChange={(event) => {
						setDays({ ...days, from: event.target.value });
					}}
				/>
			</label>
			<label>
				{messages.noteSpanTo}
				<Input
					type="date"
					className="dd-search"
					value={days.to}
					onChange={(event) => {
						setDays({ ...days, to: event.target.value });
					}}
				/>
			</label>
			{range === undefined ? (
				<>
					{both ? (
						<p className="dd-tile-note" role="alert">
							{messages.noteSpanOrder}
						</p>
					) : null}
					<button
						type="button"
						className="dd-button dd-quiet"
						onClick={() => {
							setDays(undefined);
						}}
					>
						{messages.noteCancel}
					</button>
				</>
			) : (
				<NoteEditor
					key={`${days.from}/${days.to}`}
					place={{ widgetId, at: { range } }}
					note={existing}
					writer={writer}
					opened
					onDone={() => {
						setDays(undefined);
					}}
				/>
			)}
		</div>
	);
}

/** A tile's note and its range notes, read and, where the client can, written in place. */
export function TileNotes(props: { widgetId: string; timeZone?: string; spans?: boolean }) {
	const { widgetId } = props;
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
			{/* Beside Add note, so the two stay on one line above the saved spans. */}
			{props.spans === true && writer !== undefined ? (
				<SpanAdder widgetId={widgetId} writer={writer} ranges={ranges} />
			) : null}
			{ranges.map((note) => (
				<NoteEditor
					key={note.id}
					place={{ widgetId, at: note.at }}
					note={note}
					writer={writer}
					adds={false}
					before={
						<span className="dd-note-when">
							{formatSpan(note.at.range, format, props.timeZone)}
						</span>
					}
				/>
			))}
		</div>
	);
}
