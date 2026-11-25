/** A box in the window, in CSS pixels. */
export type Box = { left: number; top: number; width: number; height: number };

/** Where the drill's modal rests, and how its two sides share it. */
export type ModalLayout = {
	sheet: Box;
	/**
	 * How wide the picture's side is: the tile the drill opened from, and the step over time
	 * under it. Absent when the modal holds the details alone.
	 */
	pane?: number;
	/** How wide the details are. */
	detail: number;
	/**
	 * Whether the tile rides into the modal as it is: at its own width, in the modal's corner,
	 * so nothing of it changes size or place while the modal grows.
	 */
	carried: boolean;
};

/** The room left between the modal and the window's edge. */
const EDGE = 24;
/** The modal's frame, which the widths its sides are given do not count. */
const FRAME = 2;
/** The modal is this wide wherever the window has the room, whatever it opened from. */
const WIDEST = 1440;
/** The details read well from this wide to this wide. */
const DETAIL = { least: 440, usual: 560, most: 720 };
/** The least the picture's side is drawn at beside the details. */
const PANE_LEAST = 320;
/** The details alone, with no room for a picture beside them. */
const ALONE = 640;
/** The modal is never taller than this, however tall the window. */
const TALLEST = 780;
const within = (value: number, least: number, most: number) =>
	Math.min(Math.max(value, least), Math.max(least, most));

type View = { width: number; height: number; phone: boolean; detail?: number | undefined };
type Tile = { width: number } | undefined;

/** The sheet centred in the window at a width, as tall as the window lets it be. */
function centred(view: { width: number; height: number }, width: number): Box {
	const height = within(view.height - EDGE * 2, 0, TALLEST);
	return {
		left: Math.round((view.width - width) / 2),
		top: Math.round((view.height - height) / 2),
		width,
		height,
	};
}

/** The details alone, as wide as they read well and the window lets them be. */
function alone(view: View, room: number, most: number): ModalLayout {
	const detail = within(room, 0, most);
	return { sheet: centred(view, detail + FRAME), detail, carried: false };
}

/**
 * The modal with its details held to the one width a host asks for (`--dd-drill-panel`): a
 * tile that leaves them that room is carried at its own width, a wider one is drawn in what
 * is left, and with no tile, or no room for one, the details stand alone.
 */
function asked(view: View, tile: Tile, detail: number): ModalLayout {
	const room = view.width - EDGE * 2 - FRAME;
	if (tile !== undefined && tile.width + detail <= room)
		return {
			sheet: centred(view, tile.width + detail + FRAME),
			pane: tile.width,
			detail,
			carried: true,
		};
	if (tile === undefined || room < PANE_LEAST + detail) return alone(view, room, detail);
	return { sheet: centred(view, room + FRAME), pane: room - detail, detail, carried: false };
}

/** How wide the details are beside a tile that cannot ride in at its own width, or beside none. */
function detailBeside(tile: Tile, width: number) {
	// A tile too wide to carry is drawn narrower, and keeps what the details can spare; a narrow
	// one, or the step over time alone, has a picture's room and the details their most.
	const wide = tile !== undefined && tile.width > width - DETAIL.least;
	return within(wide ? DETAIL.usual : DETAIL.most, DETAIL.least, width - PANE_LEAST);
}

/**
 * Where the modal rests in a window, given the tile it opened from. It is one width whatever
 * opened it: as wide as the window has room for, up to its widest, the picture on one side
 * (the tile, the step over time) and the details on the other. A tile that leaves the details
 * a width they read well at rides in at its own width, and the details take the rest; any
 * other is drawn at the width the details leave it; with no tile the picture's side holds the
 * step over time alone. In a window with no room for both, the details stand alone. On a phone
 * the modal is the screen: whether the window is a phone's is the caller's to say (`phone.ts`),
 * as the stylesheet says it, since the width measured here leaves out a scrollbar. A host may
 * ask for the details' width (`detail`): they are that wide, never wider than the window has
 * room for, and the modal is as wide as that makes it.
 */
export function modalLayout(view: View, tile: Tile): ModalLayout {
	if (view.phone)
		return {
			sheet: { left: 0, top: 0, width: view.width, height: view.height },
			detail: view.width,
			carried: false,
		};
	if (view.detail !== undefined && view.detail > 0) return asked(view, tile, view.detail);
	const room = view.width - EDGE * 2 - FRAME;
	const width = Math.min(room, WIDEST);
	if (width < PANE_LEAST + DETAIL.least) return alone(view, room, ALONE);
	const sheet = centred(view, width + FRAME);
	// What a tile at its own width leaves the details: where they read well at that, it is carried.
	const left = tile === undefined ? 0 : width - tile.width;
	if (tile !== undefined && left >= DETAIL.least && left <= DETAIL.most)
		return { sheet, pane: tile.width, detail: left, carried: true };
	const detail = detailBeside(tile, width);
	return { sheet, pane: width - detail, detail, carried: false };
}

/**
 * Whether any of a box is in the window. A tile scrolled out of it is nowhere for the modal to
 * come from or go back to: a frame flying in from under the page would point at nothing.
 */
export const inSight = (box: Box, view: { width: number; height: number }) =>
	box.left < view.width &&
	box.left + box.width > 0 &&
	box.top < view.height &&
	box.top + box.height > 0;

/** A box as the inline styles that place it. */
export const boxStyle = (box: Box) => ({
	left: `${String(box.left)}px`,
	top: `${String(box.top)}px`,
	width: `${String(box.width)}px`,
	height: `${String(box.height)}px`,
});
