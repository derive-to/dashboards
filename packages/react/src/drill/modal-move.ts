import { type Box, boxStyle } from "./modal-layout";

/** Fast out of the tile, slow into place: the modal settles, it does not bounce. */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const OPENING = 520;
const CLOSING = 360;
/** How long past its length a move is waited for before it is taken as over. */
const GRACE = 120;

/** The parts of the modal a move animates. */
export type MoveParts = {
	dialog: HTMLElement;
	sheet: HTMLElement;
	/** Everything the modal holds, at the size it has at rest. */
	inside: HTMLElement;
	/** The details, which come up beside the tile. */
	detail: HTMLElement;
	/** A picture of the tile as it stood on the page, where the tile cannot be carried. */
	from: HTMLElement | null;
};

export type Move = {
	/** The tile's box on the page; absent when the modal did not open from one in view. */
	small: Box | undefined;
	/** The tile's corners, as CSS writes them: the frame's go from these to its own. */
	corners?: string | undefined;
	/** The modal at rest. */
	large: Box;
	/** Whether the tile rides in the modal's corner as it is (`ModalLayout.carried`). */
	carried: boolean;
	opening: boolean;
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
 * The tile carried: the modal's frame goes from the tile's box to its own, and nothing inside
 * it changes size or place, so the eye follows one chart the whole way. The details come up
 * beside it once there is room for them, and are gone first on the way back.
 */
function carry(parts: MoveParts, move: Move & { small: Box }, ms: number): Animation[] {
	const eased = { duration: ms, easing: EASE, fill: "both" } as const;
	const even = { duration: ms, easing: "linear", fill: "both" } as const;
	return [
		parts.sheet.animate(way(move.opening, frame(parts, move)), eased),
		parts.detail.animate(
			move.opening
				? [
						{ opacity: 0 },
						{ opacity: 0, offset: 0.14 },
						{ opacity: 1, offset: 0.62 },
						{ opacity: 1 },
					]
				: [{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }],
			even,
		),
		parts.detail.animate(
			way(move.opening, [{ transform: "translateX(28px)" }, { transform: "none" }]),
			eased,
		),
	];
}

/**
 * A tile too wide to carry: its picture grows with the frame and fades out, and only then do
 * the modal's own contents fade in at their size, never both at once, which reads as a smear.
 * Closing, the contents fade as the frame goes back to the tile's box.
 */
function swap(parts: MoveParts, move: Move & { small: Box }, ms: number): Animation[] {
	const eased = { duration: ms, easing: EASE, fill: "both" } as const;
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
			{ duration: ms * 0.6, easing: EASE, fill: "both" },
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

/** The move for where the modal comes from: its tile carried, its tile's picture, or nothing. */
function movesOf(parts: MoveParts, move: Move, ms: number): Animation[] {
	const { small } = move;
	if (small === undefined) return rise(parts, move, ms);
	return move.carried ? carry(parts, { ...move, small }, ms) : swap(parts, { ...move, small }, ms);
}

/**
 * Run the modal's move, opening or closing. A reader who asked for less motion, and a browser
 * that animates nothing, get none: `instant` says so, and the caller goes on at once. Otherwise
 * `done` settles when the move has finished (true) or was stopped (false), and `stop` ends it
 * where it is and gives the parts back to their own styles.
 */
export function runMove(parts: MoveParts, move: Move, still: boolean) {
	if (still || !animates(parts.sheet))
		return { instant: true, done: Promise.resolve(true), stop: NOTHING_MOVING };
	const ms = move.opening ? OPENING : CLOSING;
	const moves = [...movesOf(parts, move, ms), ...dim(parts.dialog, move.opening, ms)];
	const settled = Promise.all(moves.map((m) => m.finished)).then(
		() => true,
		() => false,
	);
	// A move that never reports its end (a page whose animations are held) is taken as over a
	// moment after it should be: closing must never wait on a picture.
	const late = new Promise<boolean>((resolve) => {
		setTimeout(resolve, ms + GRACE, true);
	});
	const done = Promise.race([settled, late]);
	return {
		instant: false,
		done,
		stop: () => {
			for (const m of moves) m.cancel();
		},
	};
}
