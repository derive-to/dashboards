// Notes on a dashboard's tiles: words a person or an agent pins to a point of a chart, a span of
// time, or a whole tile. They are not part of the dashboard's document: a note outlives edits,
// publishes and restores, and is not versioned with the dashboard. A host has them only when it
// adds the notes plugin (`notes()` in `derive-dashboards`); without it nothing here is read.

import type { Grain } from "../query/types";
import type { IsoInstant } from "../types/primitives";

/**
 * Where a note sits on its tile.
 *
 * - `point`: one bucket of a chart over time, by its grain and its label as answers name it
 *   (`2026-11-02` for a day, a text time for an hour). It shows wherever that bucket is drawn at
 *   that grain; a day's note is not on a weekly chart.
 * - `range`: a span of time, from an instant to one before which it ends.
 * - `tile`: the tile as a whole.
 */
export type NoteAt =
	| { point: { grain: Grain; bucket: string } }
	| { range: { from: IsoInstant; to: IsoInstant } }
	| { tile: true };

/** Who wrote a note: a person, or an agent acting for one (`for`). */
export type NoteAuthor = { id: string; kind: "user" | "agent"; for?: string };

/** A note as the store keeps it and the endpoints answer it. One note per tile and place. */
export type Note = {
	id: string;
	dashboardId: string;
	widgetId: string;
	at: NoteAt;
	text: string;
	author: NoteAuthor;
	updatedAt: IsoInstant;
};

/** The longest note, in characters. */
export const NOTE_MAX_LENGTH = 2000;

/** The one key of a note's place on its tile: two notes never share it. */
export function noteKey(widgetId: string, at: NoteAt): string {
	if ("point" in at) return `${widgetId}|point|${at.point.grain}|${at.point.bucket}`;
	if ("range" in at) return `${widgetId}|range|${at.range.from}|${at.range.to}`;
	return `${widgetId}|tile`;
}
