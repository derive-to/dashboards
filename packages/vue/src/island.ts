import type { Load, Part, Settings, Stage } from "./parts";

// One provider's island: every Vue component under it is a part of one React tree, so they
// share one React provider and its cache. A dashboard published in one part is fresh in the
// list beside it, as it is in a React app. React itself is asked for when the first part is
// shown, and a part shown before it has arrived is drawn when it does.

export type Island = {
	/** Draws a part, or draws it again with what it now carries. */
	show: (part: Part) => void;
	/** Takes a part away. */
	hide: (key: string) => void;
	/** Draws every part again: the provider's settings changed. */
	redraw: () => void;
	/** Takes everything down, for good. */
	close: () => void;
};

/** A part still shown gives way to the same component's newer one; a new part goes last. */
function withPart(parts: ReadonlyMap<string, Part>, part: Part): Map<string, Part> {
	return new Map([...parts, [part.key, part]]);
}

/**
 * An island that loads its React side with `load`, reads the provider's settings as they are
 * when it draws, and tells `onError` of a load that failed and of a part that threw while it
 * was drawn. Changes made in one turn are drawn once. A failed load is told to every part
 * shown, and tried again when a part is next shown.
 */
export function createIsland(a: {
	load: Load;
	settings: () => Settings;
	onError: (error: unknown) => void;
}): Island {
	let parts: ReadonlyMap<string, Part> = new Map();
	let stage: Stage | undefined;
	let asked = false;
	let queued = false;
	let closed = false;
	const draw = () => {
		queued = false;
		if (!closed) stage?.draw(a.settings(), [...parts.values()]);
	};
	const redraw = () => {
		if (queued || stage === undefined) return;
		queued = true;
		queueMicrotask(draw);
	};
	const failed = (error: unknown) => {
		asked = false;
		for (const part of parts.values()) part.onFailed(error);
		a.onError(error);
	};
	const load = async () => {
		asked = true;
		try {
			const open = await a.load();
			if (closed) return;
			stage = open(a.onError);
			draw();
		} catch (error) {
			failed(error);
		}
	};
	return {
		show: (part) => {
			parts = withPart(parts, part);
			if (stage !== undefined) redraw();
			else if (!asked) void load();
		},
		hide: (key) => {
			parts = new Map([...parts].filter(([k]) => k !== key));
			redraw();
		},
		redraw,
		close: () => {
			closed = true;
			parts = new Map();
			stage?.close();
			stage = undefined;
		},
	};
}
