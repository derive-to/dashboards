/** A box in the window, in CSS pixels. */
export type Box = { left: number; top: number; width: number; height: number };

/** Where the drill's modal rests, and how its two sides share it. */
export type ModalLayout = {
	sheet: Box;
	/** How wide the tile's side is; absent when the modal holds the details alone. */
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
/** The details read well from this wide to this wide. */
const DETAIL = { least: 440, usual: 540, most: 620 };
/** The least a tile is drawn at beside the details. */
const PANE_LEAST = 320;
/** The details alone, with no tile beside them. */
const ALONE = 640;
/** The modal is never taller than this, however tall the window. */
const TALLEST = 780;
const within = (value: number, least: number, most: number) =>
	Math.min(Math.max(value, least), Math.max(least, most));

/**
 * How wide the details may be: the widths they read well at, or the one width a host asks for
 * (`--dd-drill-panel`), which they are then held to wherever the window has the room.
 */
function detailOf(asked: number | undefined) {
	if (asked === undefined || !(asked > 0)) return { ...DETAIL, alone: ALONE };
	return { least: asked, usual: asked, most: asked, alone: asked };
}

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

/**
 * Where the modal rests in a window, given the tile it opened from. A tile that leaves the
 * details their least room is carried at its own width, and the details take what is left, up
 * to their most. A wider tile is drawn narrower, at the width the details leave it. With no
 * tile, or no room for one beside the details, the details stand alone. On a phone the modal
 * is the screen: whether the window is a phone's is the caller's to say (`phone.ts`), as the
 * stylesheet says it, since the width measured here leaves out a scrollbar. A host may ask for
 * the details' width (`detail`): they are that wide, never wider than the window has room for.
 */
export function modalLayout(
	view: { width: number; height: number; phone: boolean; detail?: number | undefined },
	tile: { width: number } | undefined,
): ModalLayout {
	if (view.phone)
		return {
			sheet: { left: 0, top: 0, width: view.width, height: view.height },
			detail: view.width,
			carried: false,
		};
	const room = view.width - EDGE * 2 - FRAME;
	const wide = detailOf(view.detail);
	if (tile !== undefined && tile.width + wide.least <= room) {
		const detail = within(room - tile.width, wide.least, wide.most);
		return {
			sheet: centred(view, tile.width + detail + FRAME),
			pane: tile.width,
			detail,
			carried: true,
		};
	}
	if (tile === undefined || room < PANE_LEAST + wide.least) {
		const detail = within(room, 0, wide.alone);
		return { sheet: centred(view, detail + FRAME), detail, carried: false };
	}
	const detail = within(room - PANE_LEAST, wide.least, wide.usual);
	return { sheet: centred(view, room + FRAME), pane: room - detail, detail, carried: false };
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
