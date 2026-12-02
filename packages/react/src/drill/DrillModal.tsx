import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Held } from "../held";
import {
	type MotionSettings,
	prefersStill,
	reducedMotionQuery,
	useDashboardMotion,
} from "../motion";
import { DrillColumn, type InModal } from "./modal-context";
import {
	boxStyle,
	inSight,
	type ModalLayout,
	modalLayout,
	pictureAbove,
	sheetHeight,
} from "./modal-layout";
import { type MoveParts, runMove } from "./modal-move";
import { dashboardOf, measureTile, type PageTile, pictureOf } from "./modal-tile";
import { useFocusReturn } from "./panel-focus";
import { onPhone } from "./phone";

const useLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

const windowSize = () => ({
	width: document.documentElement.clientWidth,
	height: window.innerHeight,
	phone: onPhone(),
});

/** Where the modal rests, whether it is a phone's, and the tile it opened from when there is one on the page. */
type Place = { layout: ModalLayout; phone: boolean; tile: PageTile | undefined };

/** The modal's own elements. `Held`, so they are refs in React 18's types and React 19's alike. */
type Refs = {
	dialog: Held<HTMLDialogElement>;
	sheet: Held<HTMLDivElement>;
	/** The column's scroller, at the sheet's size inside its frame. */
	inside: Held<HTMLDivElement>;
	/** What the column holds, as tall as that is. */
	detail: Held<HTMLDivElement>;
	from: Held<HTMLDivElement>;
	/** Drawn at the width a host asks the column to be (`--dd-drill-panel`), to read it in pixels. */
	asked: Held<HTMLElement>;
};

function useRefs(): Refs {
	const dialog = useRef<HTMLDialogElement>(null);
	const sheet = useRef<HTMLDivElement>(null);
	const inside = useRef<HTMLDivElement>(null);
	const detail = useRef<HTMLDivElement>(null);
	const from = useRef<HTMLDivElement>(null);
	const asked = useRef<HTMLElement>(null);
	return useMemo(() => ({ dialog, sheet, inside, detail, from, asked }), []);
}

/** The parts a move animates, once they are all on the page. */
function partsOf(refs: Refs): MoveParts | undefined {
	const dialog = refs.dialog.current;
	const sheet = refs.sheet.current;
	const inside = refs.inside.current;
	if (dialog === null || sheet === null || inside === null) return undefined;
	return { dialog, sheet, inside, from: refs.from.current };
}

/**
 * The window as the modal is laid out in it, with the width a host asks the column to be
 * (`--dd-drill-panel`, any length): read off an element drawn that wide, so a length in any
 * unit comes back in pixels. Nothing asked is a width of nothing.
 */
function roomOf(refs: Refs) {
	const asked = refs.asked.current?.getBoundingClientRect().width ?? 0;
	return asked > 0 ? { ...windowSize(), detail: asked } : windowSize();
}

const placeIn = (refs: Refs, tile: PageTile | undefined): Place => {
	const view = roomOf(refs);
	return { layout: modalLayout(view), phone: view.phone, tile };
};

/**
 * Open the dialog and place the modal: once, where its tile stood when it opened, and again
 * for a window resized. The page's tile is given back when the modal goes.
 */
function usePlace(refs: Refs, widgetId: string | undefined, tiled: boolean) {
	const [place, setPlace] = useState<Place>();
	useLayout(() => {
		const node = refs.dialog.current;
		if (node === null) return;
		node.toggleAttribute("data-gutter", window.innerWidth > document.documentElement.clientWidth);
		node.showModal();
		// On a phone the drill is the screen, with no tile to come from.
		const tile = tiled && !onPhone() ? measureTile(widgetId, dashboardOf(node)) : undefined;
		setPlace(placeIn(refs, tile));
		const again = () => {
			setPlace((was) => was && placeIn(refs, was.tile));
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
 * the page's top) is not, and the modal rises instead.
 */
const seen = (tile: PageTile | undefined) =>
	tile !== undefined && inSight(tile.box, windowSize()) ? tile : undefined;

/** Focus goes to the step's name, or to Close while the name is not there yet. */
function focusFirst(dialog: HTMLElement) {
	const name = dialog.querySelector<HTMLElement>(".dd-drill-title");
	(name ?? dialog.querySelector<HTMLElement>(".dd-drill-close"))?.focus({ preventScroll: true });
}

/**
 * The modal shows itself: the page's tile gives way, and the modal grows from where the tile
 * stood, the tile's picture riding the move and fading before the column comes in.
 */
function enter(parts: MoveParts, place: Place, motion: MotionSettings) {
	const { layout, tile } = place;
	parts.dialog.dataset["shown"] = "";
	focusFirst(parts.dialog);
	const ms = prefersStill() ? 0 : motion.openMs;
	if (ms > 0 && tile !== undefined) tile.cell.dataset["drillLifted"] = "";
	const from = ms === 0 ? undefined : seen(tile);
	const picture = from === undefined ? undefined : pictureOf(from);
	if (picture !== undefined) parts.from?.replaceChildren(picture);
	const run = runMove(
		parts,
		{
			small: from?.box,
			corners: from?.corners,
			large: layout.sheet,
			opening: true,
			easing: motion.easing,
		},
		ms,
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
function exit(
	parts: MoveParts,
	place: Place,
	widgetId: string | undefined,
	motion: MotionSettings,
) {
	// Its bottom edge eases no more: the move starts from the sheet as it stands.
	parts.dialog.dataset["leaving"] = "";
	const ms = prefersStill() ? 0 : motion.closeMs;
	return runMove(
		parts,
		{
			small: ms === 0 ? undefined : tileNow(parts, place.tile, widgetId),
			corners: place.tile?.corners,
			large: ms === 0 ? place.layout.sheet : parts.sheet.getBoundingClientRect(),
			easing: motion.easing,
			opening: false,
		},
		ms,
	);
}

/**
 * The modal's two moves: in, once it is placed and its column has drawn; and out, which
 * `leave` starts and which ends by telling the host the drill is closed. `opened` turns true
 * once the move in has ended.
 */
function useMoves(
	refs: Refs,
	place: Place | undefined,
	a: Pick<DrillModalProps, "widgetId" | "onClose">,
) {
	const motion = useDashboardMotion();
	const moving = useRef<ReturnType<typeof runMove> | undefined>(undefined);
	const phase = useRef<"new" | "open" | "leaving">("new");
	const [opened, setOpened] = useState(false);
	const entered = useRef(false);
	const finishOpening = useCallback(() => {
		entered.current = true;
		setOpened(true);
	}, []);
	const latest = useRef({ place, onClose: a.onClose });
	latest.current = { place, onClose: a.onClose };
	useLayout(() => {
		const parts = partsOf(refs);
		if (place === undefined || phase.current !== "new" || parts === undefined) return;
		phase.current = "open";
		const run = enter(parts, place, motion);
		moving.current = run;
		if (run.instant) {
			finishOpening();
			return;
		}
		void run.done.then((finished) => {
			if (finished && moving.current === run && phase.current === "open") finishOpening();
			return finished;
		});
	}, [finishOpening, place, refs, motion]);
	// Switching off motion also ends a move already in progress.
	useLayout(() => {
		if (motion.mode === "off") moving.current?.finish();
	}, [motion.mode]);
	useEffect(() => {
		const media = reducedMotionQuery();
		const changed = () => {
			if (media?.matches) moving.current?.finish();
		};
		media?.addEventListener?.("change", changed);
		changed();
		return () => {
			media?.removeEventListener?.("change", changed);
		};
	}, []);
	useLayout(
		() => () => {
			moving.current?.stop();
			moving.current = undefined;
			phase.current = "new";
			entered.current = false;
		},
		[],
	);

	const { widgetId } = a;
	const leave = useCallback(() => {
		if (phase.current === "leaving") return;
		const opening = !entered.current;
		phase.current = "leaving";
		const parts = partsOf(refs);
		const now = latest.current.place;
		moving.current?.stop();
		if (opening || parts === undefined || now === undefined) {
			latest.current.onClose();
			return;
		}
		const run = exit(parts, now, widgetId, motion);
		moving.current = run;
		// With nothing to animate the drill closes in the same turn, as a plain dialog would.
		if (run.instant) {
			latest.current.onClose();
			return;
		}
		void run.done.then((finished) => {
			if (finished && moving.current === run) latest.current.onClose();
			return finished;
		});
	}, [refs, widgetId, motion]);
	return { leave, opened };
}

/**
 * How tall the sheet is (`sheetHeight`): full until the move in has ended and the first answer
 * has landed, then as tall as what the column holds, kept while an answer is on its way, and
 * from there never shorter than it last rested. The panel says when an answer is on its way
 * (`busy`); what the column holds is watched for every other change of its height (a chart
 * drawn, rows shown). Its top edge never moves.
 */
function useHeight(refs: Refs, place: Place | undefined, opened: boolean) {
	const [busy, setBusy] = useState(true);
	const [answered, setAnswered] = useState(false);
	const [height, setHeight] = useState<number>();
	const settled = opened && answered;
	const full = place?.layout.sheet.height;
	const latest = useRef({ settled, busy, full, height });
	latest.current = { settled, busy, full, height };
	const rested = useRef(0);
	const fit = useCallback(() => {
		const now = latest.current;
		const content = refs.detail.current?.offsetHeight;
		if (now.full === undefined || content === undefined) return;
		const was = now.height ?? now.full;
		const next = sheetHeight({ ...now, full: now.full, was, content, rested: rested.current });
		if (now.settled && !now.busy) rested.current = next;
		setHeight(next);
	}, [refs]);
	useLayout(fit, [fit, settled, busy, full]);
	useEffect(() => {
		const column = refs.detail.current;
		if (column === null || typeof ResizeObserver === "undefined") return;
		const watch = new ResizeObserver(fit);
		watch.observe(column);
		return () => {
			watch.disconnect();
		};
	}, [refs, fit]);
	const tell = useCallback((now: boolean) => {
		setBusy(now);
		if (!now) setAnswered(true);
	}, []);
	return { height: height ?? full, settled, tell };
}

export type DrillModalProps = {
	/** The dialog's name: the tile's title. */
	title: string;
	widgetId: string | undefined;
	/**
	 * The tile the drill opened from, on the page shown; absent when it is not. The modal grows
	 * out of it and keeps a picture of it over the details. `tile` is the tile drawn again, and
	 * `chart` how its kind is taken to be drawn until the page's tile says: `fills` the box it is
	 * given, a height of its `own`, or `none` to draw again. `marks` is the tile's marks as a row
	 * of columns, where it has them.
	 */
	origin?: Origin | undefined;
	/** The drill is closed: called once the modal has gone back to its tile. */
	onClose: () => void;
	/** What the modal holds. `leave` closes it the way Escape does. */
	children: (leave: () => void) => ReactNode;
};

type Origin = {
	kind: string;
	tile: ReactNode;
	chart: "fills" | "own" | "none";
	marks?: ReactNode;
};

/**
 * The picture of the tile for the panel to draw over its details (`pictureAbove`). The tile's
 * chart is drawn on the surface, without its header or its dates: the top row says its title,
 * the subject the dates.
 */
function pictureOnTop(place: Place | undefined, origin: Origin | undefined): ReactNode {
	const room = place?.layout.top;
	if (place === undefined || origin === undefined || room === undefined) return undefined;
	const picture = pictureAbove({
		room: place.phone ? undefined : room,
		drawn: place.tile?.chart,
		kind: origin.chart,
		marks: origin.marks !== undefined,
	});
	if (picture === undefined) return undefined;
	if (picture === "marks") {
		const strip: CSSProperties = { blockSize: `${String(room.strip)}px` };
		return (
			<div className="dd-drill-ontop-marks" style={strip}>
				{origin.marks}
			</div>
		);
	}
	const fill: CSSProperties & { "--dd-ontop-fill": string } = {
		"--dd-ontop-fill": `${String(room.fill)}px`,
	};
	return (
		<div
			className="dd-cell dd-drill-ontop-cell"
			data-kind={origin.kind}
			data-form={picture}
			style={fill}
		>
			{origin.tile}
		</div>
	);
}

/** The sheet as its layout places it, once it has one, at the height it is now: its own box, and the size of what it holds. */
function placedAs(layout: ModalLayout | undefined, height: number | undefined) {
	if (layout === undefined || height === undefined) return {};
	return {
		sheet: boxStyle({ ...layout.sheet, height }),
		inside: { width: `${String(layout.sheet.width - 2)}px`, height: `${String(height - 2)}px` },
	};
}

/**
 * The dashboard's drill. The tile that was clicked grows into a modal of one column: a top row
 * that names the tile, the tile's chart drawn short where it helps, then what is behind the
 * mark. Closing sends it back into its tile. It is a native modal dialog, so it owns focus
 * while it is open and nothing behind it can be reached. A host placing `DrillPanel` itself
 * owns its own surface.
 */
export function DrillModal(props: DrillModalProps) {
	const refs = useRefs();
	const { mode } = useDashboardMotion();
	const pressedOutside = useRef(false);
	const place = usePlace(refs, props.widgetId, props.origin !== undefined);
	const { leave, opened } = useMoves(refs, place, props);
	const size = useHeight(refs, place, opened);
	useFocusReturn(refs.dialog, props.widgetId);
	const placed = placedAs(place?.layout, size.height);
	const top = pictureOnTop(place, props.origin);
	const marksAbove = place !== undefined && !place.phone;
	const column = useMemo<InModal>(
		() => ({
			top,
			marksAbove,
			busy: size.tell,
			toTop: () => {
				refs.inside.current?.scrollTo({ top: 0 });
			},
		}),
		[top, marksAbove, size.tell, refs],
	);
	return (
		<dialog
			className="dd-drill-modal"
			data-dd-motion={mode}
			ref={refs.dialog}
			aria-label={props.title}
			data-settled={size.settled ? "" : undefined}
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
			<div className="dd-drill-sheet" ref={refs.sheet} style={placed.sheet}>
				<div className="dd-drill-from" ref={refs.from} aria-hidden="true" />
				<i className="dd-drill-asked" ref={refs.asked} aria-hidden="true" />
				<div className="dd-drill-inside" ref={refs.inside} style={placed.inside}>
					<div className="dd-drill-detail" ref={refs.detail}>
						<DrillColumn.Provider value={column}>{props.children(leave)}</DrillColumn.Provider>
					</div>
				</div>
			</div>
		</dialog>
	);
}
