import type { TileResult } from "@derive-to/dashboards-core";
import { answeredWith } from "./tile-queries";

// The answers a provider has lately drawn, so a dashboard opened again shows what it showed
// while its tiles ask again. It outlives the board, and is of one viewer and one client: the
// provider makes a new one when either changes. A tile's key holds all its answer depends on
// (`tileKeys`), so an answer is only ever shown for the question it answered.

/** The most answers held, and the most rows among them: the longest unused go first. */
const MOST = { answers: 200, rows: 50_000 };

function sizeOf(result: TileResult) {
	if ("error" in result) return { answers: 0, rows: 0 };
	const others = Object.values(answeredWith(result));
	return {
		answers: 1 + others.length,
		rows: others.reduce((n, answer) => n + answer.rows.length, result.rows.length),
	};
}

/** Whether an answer may be shown again: a refusal, or one the viewer may not see, never is. */
const keeps = (result: TileResult) => !("error" in result) && result.unreadable !== true;

/** What a tile store reads and writes of the provider's memory. */
export type AnswerMemory = {
	get: (key: string) => TileResult | undefined;
	/**
	 * Holds a key's newest answer. One that may not be shown again takes away every answer held
	 * for its widget: a viewer refused under one filter is not shown what another once gave.
	 */
	put: (key: string, result: TileResult) => void;
	/** Forgets everything: the viewer was turned away, or a dashboard was refused. */
	clear: () => void;
};

/** The memory of a provider that names no viewer: it holds nothing. */
export const NO_MEMORY: AnswerMemory = { get: () => {}, put: () => {}, clear: () => {} };

export function createAnswerMemory(most = MOST): AnswerMemory {
	const held = new Map<string, TileResult>();
	let rows = 0;
	let answers = 0;
	const drop = (key: string) => {
		const was = held.get(key);
		if (was === undefined) return;
		const size = sizeOf(was);
		rows -= size.rows;
		answers -= size.answers;
		held.delete(key);
	};
	return {
		get: (key) => {
			const result = held.get(key);
			// Read again, it is the latest used.
			if (result !== undefined) {
				held.delete(key);
				held.set(key, result);
			}
			return result;
		},
		put: (key, result) => {
			// Taken out first, so a key put again is the newest.
			drop(key);
			if (!keeps(result)) {
				for (const [other, { widgetId }] of held) if (widgetId === result.widgetId) drop(other);
				return;
			}
			// One answer past the whole room is not held, rather than every other one let go for it.
			const size = sizeOf(result);
			if (size.rows > most.rows || size.answers > most.answers) return;
			held.set(key, result);
			rows += size.rows;
			answers += size.answers;
			for (const oldest of held.keys()) {
				if (answers <= most.answers && rows <= most.rows) break;
				drop(oldest);
			}
		},
		clear: () => {
			held.clear();
			answers = 0;
			rows = 0;
		},
	};
}
