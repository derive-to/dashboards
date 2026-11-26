import {
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Held } from "../held";
import { DrillPicture, InDrillModal, TileBeside } from "./modal-context";
import { boxStyle, inSight, type ModalLayout, modalLayout } from "./modal-layout";
import { type MoveParts, runMove } from "./modal-move";
import { dashboardOf, measureTile, type PageTile, pictureOf, whenDrawn } from "./modal-tile";
import { useFocusReturn } from "./panel-focus";
import { onPhone } from "./phone";

const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

const windowSize = () => ({
	width: document.documentElement.clientWidth,
	height: window.innerHeight,
	phone: onPhone(),
});

const prefersStill = () =>
	typeof globalThis.matchMedia === "function" &&
	globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where the modal rests, and the tile it opened from when there is one in view. */
type Place = { layout: ModalLayout; tile: PageTile | undefined };

/** The modal's own elements. `Held`, so they are refs in React 18's types and React 19's alike. */
type Refs = {
	dialog: Held<HTMLDialogElement>;
	sheet: Held<HTMLDivElement>;
	inside: Held<HTMLDivElement>;
	origin: Held<HTMLDivElement>;
	detail: Held<HTMLDivElement>;
	from: Held<HTMLDivElement>;
	/** Drawn at the width a host asks the details to be (`--dd-drill-panel`), to read it in pixels. */
	asked: Held<HTMLElement>;
};

function useRefs(): Refs {
	const dialog = useRef<HTMLDialogElement>(null);
	const sheet = useRef<HTMLDivElement>(null);
	const inside = useRef<HTMLDivElement>(null);
	const origin = useRef<HTMLDivElement>(null);
	const detail = useRef<HTMLDivElement>(null);
	const from = useRef<HTMLDivElement>(null);
	const asked = useRef<HTMLElement>(null);
	return useMemo(() => ({ dialog, sheet, inside, origin, detail, from, asked }), []);
}

/** The parts a move animates, once they are all on the page. */
function partsOf(refs: Refs): MoveParts | undefined {
	const dialog = refs.dialog.current;
	const sheet = refs.sheet.current;
	const inside = refs.inside.current;
	const detail = refs.detail.current;
	if (dialog === null || sheet === null || inside === null || detail === null) return undefined;
	return { dialog, sheet, inside, detail, from: refs.from.current };
}

/**
 * The window as the modal is laid out in it, with the width a host asks the details to be
 * (`--dd-drill-panel`, any length): read off an element drawn that wide, so a length in any
 * unit comes back in pixels. Nothing asked is a width of nothing.
 */
function roomOf(refs: Refs) {
	const asked = refs.asked.current?.getBoundingClientRect().width ?? 0;
	return asked > 0 ? { ...windowSize(), detail: asked } : windowSize();
}

/**
 * Open the dialog and place the modal: once, where its tile stood when it opened, and again
 * for a window resized. The page's tile is given back when the modal goes.
 */
function usePlace(
	refs: Refs,
	widgetId: string | undefined,
	{ tiled, beside }: { tiled: boolean; beside: boolean },
) {
	const [place, setPlace] = useState<Place>();
	useLayout(() => {
		const node = refs.dialog.current;
		if (node === null) return;
		node.toggleAttribute("data-gutter", window.innerWidth > document.documentElement.clientWidth);
		node.showModal();
		const view = roomOf(refs);
		// On a phone the drill is the screen, with no tile beside it to come from.
		const tile = tiled && !view.phone ? measureTile(widgetId, dashboardOf(node)) : undefined;
		// The tile is where the modal comes from either way; it is laid out for only where it is
		// drawn again.
		const drawn = (from: PageTile | undefined) => (beside ? from : undefined);
		setPlace({ layout: modalLayout(view, drawn(tile)), tile });
		const again = () => {
			setPlace((was) => was && { ...was, layout: modalLayout(roomOf(refs), drawn(was.tile)) });
		};
		window.addEventListener("resize", again);
		return () => {
			window.removeEventListener("resize", again);
			delete tile?.cell.dataset["drillLifted"];
			node.close();
		};
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- placed once, where its tile stood when it opened
	}, []);
	return place;
}

/**
 * The tile, where the modal can come from it: one scrolled out of the window (a link opened at
 * the page's top) is not, and the modal rises instead, with the tile at its left all the same.
 */
const seen = (tile: PageTile | undefined) =>
	tile !== undefined && inSight(tile.box, windowSize()) ? tile : undefined;

/**
 * The modal shows itself: the page's tile gives way to the modal's, and the modal grows from
 * where the tile stood. A tile that cannot be carried leaves its picture behind for the move.
 */
function enter(parts: MoveParts, place: Place) {
	const { layout, tile } = place;
	parts.dialog.dataset["shown"] = "";
	parts.dialog
		.querySelector<HTMLElement>(".dd-drill-title, .dd-drill-close")
		?.focus({ preventScroll: true });
	if (tile !== undefined) tile.cell.dataset["drillLifted"] = "";
	const from = seen(tile);
	const picture = from === undefined || layout.carried ? undefined : pictureOf(from);
	if (picture !== undefined) parts.from?.replaceChildren(picture);
	const run = runMove(
		parts,
		{
			small: from?.box,
			corners: from?.corners,
			large: layout.sheet,
			carried: layout.carried,
			opening: true,
		},
		prefersStill(),
	);
	void run.done.then((finished) => {
		// Its own styles hold it from here, so a resized window can place it again.
		if (finished) run.stop();
		parts.from?.replaceChildren();
		return finished;
	});
	return run;
}

/** Where the modal's tile is now, if it is in the window: a window resized, or a page scrolled, may have moved it. */
function tileNow(parts: MoveParts, tile: PageTile | undefined, widgetId: string | undefined) {
	if (tile === undefined) return;
	const box = measureTile(widgetId, dashboardOf(parts.dialog))?.box ?? tile.box;
	return inSight(box, windowSize()) ? box : undefined;
}

/** The modal goes back to where its tile is now, or sinks away where the tile is out of the window. */
function exit(parts: MoveParts, place: Place, widgetId: string | undefined) {
	const { tile } = place;
	// The tile goes back to the page's ground: the picture's side gives up its own on the way.
	parts.dialog.dataset["leaving"] = "";
	return runMove(
		parts,
		{
			small: tileNow(parts, tile, widgetId),
			corners: tile?.corners,
			large: parts.sheet.getBoundingClientRect(),
			carried: place.layout.carried,
			opening: false,
		},
		prefersStill(),
	);
}

/**
 * The modal's two moves: in, once it is placed and the tile inside it has drawn; and out, which
 * `leave` starts and which ends by telling the host the drill is closed.
 */
function useMoves(
	refs: Refs,
	place: Place | undefined,
	a: Pick<DrillModalProps, "widgetId" | "onClose">,
) {
	const moving = useRef<{ stop: () => void } | undefined>(undefined);
	const phase = useRef<"new" | "open" | "leaving">("new");
	const latest = useRef({ place, onClose: a.onClose });
	latest.current = { place, onClose: a.onClose };
	useEffect(() => {
		const parts = partsOf(refs);
		if (place === undefined || phase.current !== "new" || parts === undefined) return;
		return whenDrawn(refs.origin.current, () => {
			phase.current = "open";
			moving.current = enter(parts, place);
		});
	}, [place, refs]);
	useEffect(
		() => () => {
			moving.current?.stop();
		},
		[],
	);
	const { widgetId } = a;
	return useCallback(() => {
		if (phase.current === "leaving") return;
		phase.current = "leaving";
		const parts = partsOf(refs);
		const now = latest.current.place;
		moving.current?.stop();
		if (parts === undefined || now === undefined) {
			latest.current.onClose();
			return;
		}
		const run = exit(parts, now, widgetId);
		moving.current = run;
		// With nothing to animate the drill closes in the same turn, as a plain dialog would.
		if (run.instant) {
			latest.current.onClose();
			return;
		}
		void run.done.then((finished) => {
			latest.current.onClose();
			return finished;
		});
	}, [refs, widgetId]);
}

export type DrillModalProps = {
	/** The dialog's name: the tile's title. */
	title: string;
	widgetId: string | undefined;
	/**
	 * The tile the drill opened from, drawn again inside; absent when it is not on the page
	 * shown. `beside: false` says the modal grows out of the tile but does not draw it again: a
	 * tile that is one number, which the details say large at their head. The picture's side
	 * then holds the step over time alone.
	 */
	origin?: { kind: string; tile: ReactNode; beside?: boolean } | undefined;
	/** The drill is closed: called once the modal has gone back to its tile. */
	onClose: () => void;
	/** What the modal holds beside the tile. `leave` closes it the way Escape does. */
	children: (leave: () => void) => ReactNode;
};

/**
 * How tall the tile's cell is in the modal. Carried, it is the page's box, at the page's
 * height. Drawn at another width, a tile whose height is its own (a table, a chart of rows:
 * the stylesheet says `--dd-cell-height: auto` of such a cell) is as tall as what it draws
 * there, and any other keeps the page's height. A cell is sized without looking at what it
 * holds, so a chart that fills its box (columns over time, a line) given no height was drawn
 * at none: its title alone, over the step over time's.
 */
function cellHeight(layout: ModalLayout, tile: PageTile) {
	const page = `${String(tile.height)}px`;
	return layout.carried ? page : `var(--dd-cell-height, ${page})`;
}

/**
 * The picture's side, at the modal's left: the tile the drill opened from, in a cell of its
 * own kind and at the size the page's has when it is carried, and under it a place the panel
 * draws the step over time into (`DrillPicture`). A tile that is one number is not drawn
 * again (the details say it large at their head), and the place has the side to itself.
 */
function Origin(props: {
	refs: Refs;
	place: Place;
	origin: DrillModalProps["origin"];
	onPicture: (place: HTMLElement | null) => void;
}) {
	const { layout, tile } = props.place;
	const { origin } = props;
	if (layout.pane === undefined) return null;
	const drawn = origin !== undefined && origin.beside !== false && tile !== undefined;
	return (
		<div
			className="dd-drill-origin"
			ref={props.refs.origin}
			style={{ inlineSize: `${String(layout.pane)}px` }}
		>
			{drawn ? (
				<div
					className="dd-cell dd-drill-origin-cell"
					data-kind={origin.kind}
					style={{ blockSize: cellHeight(layout, tile) }}
				>
					{origin.tile}
				</div>
			) : null}
			<div className="dd-drill-picture" ref={props.onPicture} />
		</div>
	);
}

/** The sheet's size inside its edge, which what it holds keeps while the sheet grows around it. */
const insideOf = (layout: ModalLayout) => ({
	width: `${String(layout.sheet.width - 2)}px`,
	height: `${String(layout.sheet.height - 2)}px`,
});

/**
 * The modal's two sides: the picture's, where it has one, and the details, which are told what
 * stands beside them (the tile drawn again, a place for the step over time).
 */
function Sides(props: {
	refs: Refs;
	place: Place | undefined;
	origin: DrillModalProps["origin"];
	children: ReactNode;
}) {
	// Where the panel draws the step over time: the picture's side, once it is on the page.
	const [picture, setPicture] = useState<HTMLElement | null>(null);
	const { place, origin } = props;
	const paned = place?.layout.pane !== undefined;
	const drawn = origin !== undefined && origin.beside !== false;
	return (
		<>
			{place === undefined ? null : (
				<Origin refs={props.refs} place={place} origin={origin} onPicture={setPicture} />
			)}
			<div className="dd-drill-detail" ref={props.refs.detail}>
				<InDrillModal.Provider value={true}>
					<TileBeside.Provider value={drawn && paned}>
						<DrillPicture.Provider value={paned ? picture : undefined}>
							{props.children}
						</DrillPicture.Provider>
					</TileBeside.Provider>
				</InDrillModal.Provider>
			</div>
		</>
	);
}

/**
 * The sheet as its layout places it, once it has one: its own box, the size of what it holds,
 * and whether it holds the details alone, which a view that needs the width may then widen.
 */
function placedAs(layout: ModalLayout | undefined) {
	if (layout === undefined) return {};
	return {
		sheet: boxStyle(layout.sheet),
		inside: insideOf(layout),
		alone: layout.pane === undefined ? "" : undefined,
	};
}

/**
 * The dashboard's drill. The tile that was clicked lifts off the page and grows into a modal:
 * the tile at its left, drawn as it was, and what is behind the mark beside it. Closing sends
 * it back into its place. It is a native modal dialog, so it owns focus while it is open and
 * nothing behind it can be reached. A host placing `DrillPanel` itself owns its own surface.
 */
export function DrillModal(props: DrillModalProps) {
	const refs = useRefs();
	const pressedOutside = useRef(false);
	const place = usePlace(refs, props.widgetId, {
		tiled: props.origin !== undefined,
		beside: props.origin?.beside !== false,
	});
	const leave = useMoves(refs, place, props);
	useFocusReturn(refs.dialog, props.widgetId);
	const placed = placedAs(place?.layout);
	return (
		<dialog
			className="dd-drill-modal"
			ref={refs.dialog}
			aria-label={props.title}
			onKeyDown={(event) => {
				event.stopPropagation();
			}}
			onCancel={(event) => {
				event.preventDefault();
				leave();
			}}
			onPointerDown={(event) => {
				pressedOutside.current = event.target === event.currentTarget;
			}}
			onPointerUp={(event) => {
				if (pressedOutside.current && event.target === event.currentTarget) leave();
			}}
		>
			<div
				className="dd-drill-sheet"
				data-alone={placed.alone}
				ref={refs.sheet}
				style={placed.sheet}
			>
				<div className="dd-drill-from" ref={refs.from} aria-hidden="true" />
				<i className="dd-drill-asked" ref={refs.asked} aria-hidden="true" />
				<div className="dd-drill-inside" ref={refs.inside} style={placed.inside}>
					<Sides refs={refs} place={place} origin={props.origin}>
						{props.children(leave)}
					</Sides>
				</div>
			</div>
		</dialog>
	);
}
