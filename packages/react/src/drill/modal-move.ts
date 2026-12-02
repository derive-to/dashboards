import { drillEasing } from "../motion";
import { type Box, boxStyle } from "./modal-layout";

/** How long past its length a move is waited for before it is taken as over. */
const GRACE = 120;

/** The parts of the modal a move animates. */
export type MoveParts = {
	dialog: HTMLElement;
	sheet: HTMLElement;
	/** Everything the modal holds, at the size it has at rest. */
	inside: HTMLElement;
	/** A picture of the tile as it stood on the page, which rides the move and fades. */
	from: HTMLElement | null;
};

export type Move = {
	/** The tile's box on the page; absent when the modal did not open from one in view. */
	small: Box | undefined;
	/** The tile's corners, as CSS writes them: the frame's go from these to its own. */
	corners?: string | undefined;
	/** The modal at rest. */
	large: Box;
	opening: boolean;
	easing: string;
};

type Frames = Keyframe[];

/** The frame at the tile's box with the tile's corners, then at its own with its own. */
function frame(parts: MoveParts, move: Move & { small: Box }): Frames {
	const own = getComputedStyle(parts.sheet).borderRadius;
	return [
		{ ...boxStyle(move.small), borderRadius: move.corners ?? own },
		{ ...boxStyle(move.large), borderRadius: own },
	];
}

/** The frames as given when opening, and back to front when closing. */
const way = (opening: boolean, frames: Frames) => (opening ? frames : frames.toReversed());

/**
 * Out of the tile: its picture grows with the frame and fades out, and only then do the
 * modal's own contents fade in at their size, never both at once, which reads as a smear.
 * Closing, the contents fade as the frame goes back to the tile's box.
 */
function swap(parts: MoveParts, move: Move & { small: Box }, ms: number): Animation[] {
	const eased = { duration: ms, easing: move.easing, fill: "both" } as const;
	const even = { duration: ms, easing: "linear", fill: "both" } as const;
	const scale = move.small.width / move.large.width;
	const moves = [
		parts.sheet.animate(way(move.opening, frame(parts, move)), eased),
		parts.inside.animate(
			way(move.opening, [{ transform: `scale(${String(scale)})` }, { transform: "none" }]),
			eased,
		),
		parts.inside.animate(
			move.opening
				? [
						{ opacity: 0 },
						{ opacity: 0, offset: 0.24 },
						{ opacity: 1, offset: 0.64 },
						{ opacity: 1 },
					]
				: [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }],
			even,
		),
	];
	if (parts.from === null || !move.opening) return moves;
	return [
		...moves,
		parts.from.animate(
			[{ transform: "none" }, { transform: `scale(${String(1 / scale)})` }],
			eased,
		),
		parts.from.animate([{ opacity: 1 }, { opacity: 0, offset: 0.22 }, { opacity: 0 }], even),
	];
}

/** With no tile to come from, the modal comes up in place. */
function rise(parts: MoveParts, move: Move, ms: number): Animation[] {
	return [
		parts.sheet.animate(
			way(move.opening, [
				{ opacity: 0, transform: "translateY(10px) scale(0.985)" },
				{ opacity: 1, transform: "none" },
			]),
			{ duration: ms * 0.6, easing: move.easing, fill: "both" },
		),
	];
}

/** The page behind dims as the modal opens. A browser that cannot animate the backdrop shows it at once. */
function dim(dialog: HTMLElement, opening: boolean, ms: number): Animation[] {
	try {
		return [
			dialog.animate(way(opening, [{ opacity: 0 }, { opacity: 1 }]), {
				duration: ms,
				easing: "ease",
				fill: "both",
				pseudoElement: "::backdrop",
			}),
		];
	} catch {
		return [];
	}
}

/** There is nothing to stop where nothing moves. */
const NOTHING_MOVING = () => {
	// Nothing is moving.
};

/** Whether this browser animates elements at all: one that does not shows each state at once. */
const animates = (el: HTMLElement) => typeof el.animate === "function";

/** The move for where the modal comes from: its tile's picture, or nothing. */
function movesOf(parts: MoveParts, move: Move, ms: number): Animation[] {
	const { small } = move;
	return small === undefined ? rise(parts, move, ms) : swap(parts, { ...move, small }, ms);
}

/**
 * Run the modal's move, opening or closing. A reader who asked for less motion, and a browser
 * that animates nothing, get none: `instant` says so, and the caller goes on at once. Otherwise
 * `done` settles when the move has finished (true) or was stopped (false), and `stop` ends it
 * where it is and gives the parts back to their own styles.
 */
export function runMove(parts: MoveParts, move: Move, ms: number) {
	if (ms === 0 || !animates(parts.sheet))
		return {
			instant: true,
			done: Promise.resolve(true),
			stop: NOTHING_MOVING,
			finish: NOTHING_MOVING,
		};
	const moves = [
		...movesOf(parts, { ...move, easing: drillEasing(move.easing) }, ms),
		...dim(parts.dialog, move.opening, ms),
	];
	// Some browsers hold animations without reporting an end. Release the dialog after its
	// deadline, and clear the timer when a long custom move ends or is interrupted early.
	const done = new Promise<boolean>((resolve) => {
		const timer = setTimeout(resolve, ms + GRACE, true);
		const end = (finished: boolean) => {
			clearTimeout(timer);
			resolve(finished);
			return finished;
		};
		void Promise.all(moves.map((m) => m.finished)).then(
			() => end(true),
			() => end(false),
		);
	});
	return {
		instant: false,
		done,
		finish: () => {
			for (const m of moves) {
				if (m.playState === "running" || m.playState === "paused") m.finish();
			}
		},
		stop: () => {
			for (const m of moves) m.cancel();
		},
	};
}
