import type { TileChart } from "./modal-tile";

/** A box in the window, in CSS pixels. */
export type Box = { left: number; top: number; width: number; height: number };

/** Where the drill's modal rests: one column, centred. */
export type ModalLayout = {
	/**
	 * The sheet at full height. Its top edge is where the sheet's always is; the sheet itself is
	 * as tall as what it holds, up to this, and never shorter than it has rested (`sheetHeight`).
	 */
	sheet: Box;
	/** How wide the column is, inside the sheet's frame. */
	detail: number;
	/**
	 * The room the picture over the details has, by the sheet's full height; none where the
	 * sheet is too short for one, or the drill is a phone's screen.
	 */
	top: Top | undefined;
};

/**
 * How tall the picture over the details may be, each way it is drawn: the tile's chart where it
 * fills the box it is given (`fill`), the most the tile's chart may ask for where it has a
 * height of its own (`most`: bars lying down, a heatmap), and the tile's marks as a row of
 * columns, which stands in for a chart taller than that or for a tile with none (`strip`).
 */
export type Top = { fill: number; most: number; strip: number };

/** The room left between the modal and the window's edge. */
const EDGE = 24;
/** The modal's frame, which the column's width does not count. */
const FRAME = 2;
/** The column is this wide wherever the window has the room: the width the details read best at. */
const WIDEST = 720;
/** The modal is never taller than this, however tall the window. */
const TALLEST = 780;
/** The least full height at which the picture on top is drawn at its usual size: it and four rows of a breakdown fit. */
const TOP_USUAL = 668;
/** The least full height that has a picture on top at all, drawn smaller: under it the details start at the name. */
const TOP_LEAST = 520;
/** The share of the full height a tile's chart with a height of its own may take, and the most whatever the height. */
const TOP_SHARE = 0.4;
const TOP_MOST = 320;
/** The least a sheet is drawn at, so a short answer is not a sliver. */
const SHORTEST = 400;

const within = (value: number, least: number, most: number) =>
	Math.min(Math.max(value, least), Math.max(least, most));

type View = { width: number; height: number; phone: boolean; detail?: number | undefined };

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
 * Where the modal rests in a window. It is one column whatever opened it: as wide as the
 * details read best, or the room the window has where that is less, centred. A host may ask
 * for the column's width (`detail`): it is that wide, never wider than the window has room for.
 * On a phone the modal is the screen: whether the window is a phone's is the caller's to say
 * (`phone.ts`), as the stylesheet says it, since the width measured here leaves out a
 * scrollbar.
 */
export function modalLayout(view: View): ModalLayout {
	if (view.phone)
		return {
			sheet: { left: 0, top: 0, width: view.width, height: view.height },
			detail: view.width,
			top: undefined,
		};
	const room = view.width - EDGE * 2 - FRAME;
	const asked = view.detail !== undefined && view.detail > 0 ? view.detail : WIDEST;
	const detail = within(asked, 0, room);
	const sheet = centred(view, detail + FRAME);
	return { sheet, detail, top: topOf(sheet.height) };
}

/**
 * The room for the picture over the details in a sheet of a full height. A reader opens a
 * drill to see a part of a chart, so the chart stays in view wherever it can: at its usual
 * size where it and a few rows of a breakdown fit, smaller in a shorter window, and not at all
 * only where the sheet would hold little else. A chart with a height of its own is given up to
 * two fifths of the sheet; taller, its marks are drawn as a row of columns in its place.
 */
export function topOf(full: number): Top | undefined {
	if (full < TOP_LEAST) return undefined;
	const most = Math.min(TOP_MOST, Math.round(full * TOP_SHARE));
	return full >= TOP_USUAL ? { fill: 152, most, strip: 112 } : { fill: 120, most, strip: 92 };
}

/** Which picture of its tile a drill has over its details. */
export type Picture = "fills" | "own" | "marks";

/**
 * Which picture of the tile is drawn over the details, where the sheet has room for one
 * (`room`). The tile's own chart wherever that reads there: at the height the sheet gives
 * where the chart fills its box (`fills`), at its own height where it has one and the sheet has
 * that much room (`own`). A tile still loading (`drawn` undefined) has its place held if its
 * kind is one that fills, and gives it up if it turns out otherwise; any other gets nothing,
 * since a picture coming in later would move what a reader is reading. A tile drawn on the
 * page that gets no chart gets its marks as a row of columns (`marks`), where it has them: a
 * chart too tall to draw again, a table, a number with a trend.
 */
export function pictureAbove(a: {
	room: Top | undefined;
	/** How the page's tile is drawn; undefined while its answer is on its way. */
	drawn: TileChart | undefined;
	/** How the tile's kind is taken to be drawn until the page's tile says. */
	kind: "fills" | "own" | "none";
	/** Whether the tile has marks to draw as a row of columns. */
	marks: boolean;
}): Picture | undefined {
	if (a.room === undefined) return undefined;
	if (a.drawn === undefined) return a.kind === "fills" ? "fills" : undefined;
	if (a.kind !== "none") {
		if (a.drawn === "fills") return "fills";
		if (a.drawn !== "none" && a.drawn.own <= a.room.most) return "own";
	}
	return a.marks ? "marks" : undefined;
}

/**
 * How tall the sheet rests, given how tall what it holds is (`content`, its frame not counted)
 * and its full height: as tall as what it holds, never taller than full height, never shorter
 * than the least a sheet is drawn at (or full height, where that is less).
 */
export function restingHeight(content: number, full: number): number {
	return within(Math.ceil(content) + FRAME, Math.min(SHORTEST, full), full);
}

/** What the sheet's height is decided from, at one moment. */
export type Sizing = {
	/** The height it has now. */
	was: number;
	/** Its full height. */
	full: number;
	/** How tall what it holds is now. */
	content: number;
	/** The opening move has ended and the first answer has landed. */
	settled: boolean;
	/** An answer is on its way: a step, a view, a page. */
	busy: boolean;
	/** The height it last rested at since it opened; none before its first answer has landed. */
	rested: number;
};

/**
 * The sheet's height: full until it has settled, then as tall as what it holds. While an
 * answer is on its way it keeps the height it had, so it moves once, when the answer lands,
 * and never for a loading state. Once it has rested it only grows: a shorter answer leaves it
 * as tall as it was, so stepping along a chart's marks, each with its own count of rows, moves
 * its bottom edge down at most and never up and down. Only a window made shorter takes it down.
 */
export function sheetHeight(at: Sizing): number {
	if (!at.settled) return at.full;
	if (at.busy) return Math.min(at.was, at.full);
	return Math.max(restingHeight(at.content, at.full), Math.min(at.rested, at.full));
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
