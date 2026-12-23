import type { KindSize, LayoutItem, Tab } from "@derive-to/dashboards-core";
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import {
	commit,
	type Drag,
	dragged,
	follow,
	hold,
	KEYS,
	type Mode,
	nextStep,
	same,
	stepsOf,
} from "./arrange-steps";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { leastSize } from "./kinds/opens";
import { boxesIn, type Landing, landed, landingOf } from "./landing";
import { useStable } from "./stable";
import { madeTab } from "./steps-context";

/** The place being previewed, and while a pointer drags the tile there, where it started. */
type Preview = Landing & { from?: LayoutItem | undefined };

const sameLayout = (a: Landing["layout"] = [], b: Landing["layout"] = []) =>
	a.length === b.length && a.every((item, i) => same(item, b[i]));

const sameLanding = (a: Landing | undefined, b: Landing | undefined) =>
	same(a?.item, b?.item) && a?.tab === b?.tab && sameLayout(a?.layout, b?.layout);

/**
 * A preview that only changes when its place does: a pointer moving inside one grid cell
 * draws nothing again.
 */
function usePreview() {
	const [preview, setPreview] = useState<Preview>();
	const last = useRef<Preview | undefined>(undefined);
	const show = (to?: Landing, from?: LayoutItem) => {
		const now = last.current;
		if (sameLanding(now, to) && same(now?.from, from)) return;
		last.current = to === undefined ? undefined : { ...to, from };
		setPreview(last.current);
	};
	return { preview, show: useStable(show) };
}

/** The tab a dragged tile is over, marked in the strip, which is not the grid's to draw. */
function useMarkedTab(id: string | undefined) {
	useEffect(() => {
		if (id === undefined) return;
		const tab = document.querySelector(`.dd-tabs [data-tab="${CSS.escape(id)}"]`);
		tab?.toggleAttribute("data-drop", true);
		return () => {
			tab?.toggleAttribute("data-drop", false);
		};
	}, [id]);
}

/** The pointer and key handlers of one tile's grip or corner, reading the draft as it is when they run. */
type Arranging = {
	edit: () => DraftEditor;
	tab: () => Tab;
	/** The tab with every edit made, those not drawn yet too. */
	made: () => Tab;
	grid: () => HTMLElement | null;
	placedAt: (item: LayoutItem) => string;
	/** The smallest a kind reads at. */
	least: (kind: string | undefined) => KindSize;
};

/** The smallest the tile's kind reads at, from the draft's own widget. */
const leastOf = (a: Arranging, widget: string) =>
	a.least(a.edit().draft?.doc.widgets[widget]?.kind);

/** An arrow key on a handle: a cell's move (or with Shift, a resize), then where the tile is now. */
const onKey =
	(a: Arranging, send: (wanted: Landing) => Promise<void>, item: LayoutItem, mode: Mode) =>
	(event: KeyboardEvent<HTMLElement>) => {
		const key = KEYS[event.key];
		if (key === undefined) return;
		event.preventDefault();
		const how = {
			mode: event.shiftKey ? ("resize" as const) : mode,
			least: leastOf(a, item.widget),
		};
		// From where the tile is by now: a run of presses comes faster than the tile is drawn.
		const now = a.made().layout.find((i) => i.widget === item.widget) ?? item;
		const wanted = nextStep(a.made(), now, how, key);
		// A screen reader hears where the tile is now, and its size, not only "saved".
		// Read once the saved layout is drawn: right after the save, the tab is still the old one.
		const said = async () => {
			await send({ item: wanted });
			requestAnimationFrame(() => {
				const placed = a.tab().layout.find((i) => i.widget === item.widget) ?? wanted;
				const status = a.grid()?.querySelector(".dd-placed");
				if (status) status.textContent = a.placedAt(placed);
			});
		};
		void said();
	};

function handlers(
	a: Arranging,
	drag: { current: Drag | undefined },
	show: (to?: Landing, from?: LayoutItem) => void,
) {
	const send = (wanted: Landing) => commit(a.edit(), a.made(), wanted, show);
	const landing = (d: Drag, pointer: { clientX: number; clientY: number }) =>
		landingOf(d, a.tab(), {
			item: dragged(d, pointer),
			pointer,
			least: (widget) => leastOf(a, widget),
		});
	// The drop is read from the pointer itself, never from a preview that may not be drawn yet.
	const drop = (at?: { clientX: number; clientY: number }) => {
		const d = drag.current;
		drag.current = undefined;
		if (d === undefined) return;
		follow(d);
		hold(a.grid());
		void send(landing(d, at ?? d.last));
	};
	return (item: LayoutItem, mode: Mode) => ({
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			const cell = event.currentTarget.closest<HTMLElement>(".dd-cell");
			const step = stepsOf(a.grid(), a.tab().layout, { cell, rows: item.h });
			hold(a.grid(), step);
			const { clientX: x0, clientY: y0 } = event;
			const last = { clientX: x0, clientY: y0 };
			drag.current = {
				mode,
				x0,
				y0,
				start: item,
				step,
				cell,
				last,
				least: leastOf(a, item.widget),
				boxes: boxesIn(a.grid(), item.widget),
			};
			show({ item }, mode === "move" ? item : undefined);
		},
		onPointerMove: (event: PointerEvent<HTMLElement>) => {
			const d = drag.current;
			if (d === undefined) return;
			d.last = { clientX: event.clientX, clientY: event.clientY };
			follow(d, event);
			show(landing(d, event), d.mode === "move" ? d.start : undefined);
		},
		onPointerUp: (event: PointerEvent<HTMLElement>) => {
			drop(event);
		},
		// A browser that lets go of the pointer without a pointer up still drops the tile where it was.
		onLostPointerCapture: () => {
			drop();
		},
		onPointerCancel: () => {
			if (drag.current !== undefined) follow(drag.current);
			drag.current = undefined;
			hold(a.grid());
			show();
		},
		onKeyDown: onKey(a, send, item, mode),
	});
}

/**
 * Moving and resizing tiles on one tab of a draft. While a tile is dragged it follows the
 * pointer, an outline shows where it will land, snapped to the grid, and the tiles `placeItem`
 * must move for it make room; nothing else moves, and the rows keep the heights they had when
 * the drag began. At the side of another tile it shares that one's row; over a tab it goes to
 * that tab. Letting go sends one edit. The arrow
 * keys on a tile's handle move it a cell at a time, and with Shift resize it. The preview holds
 * until the draft has the move, so nothing jumps back. `handle` keeps one identity, so tiles
 * that did not move are not drawn again.
 */
export function useArrange(edit: DraftEditor, tab: Tab) {
	const { messages, renderers } = useDashboards();
	const gridRef = useRef<HTMLDivElement>(null);
	const drag = useRef<Drag | undefined>(undefined);
	const { preview, show } = usePreview();
	const latest = useRef({ edit, tab });
	latest.current = { edit, tab };
	const placed = useMemo(
		() => (preview === undefined || preview.tab !== undefined ? tab.layout : landed(tab, preview)),
		[tab, preview],
	);
	const moving = preview?.item.widget;
	const from = preview?.from;
	// While dragging, the tile is drawn where it started (and follows the pointer); the outline is where it lands.
	const layout =
		from === undefined ? placed : placed.map((i) => (i.widget === from.widget ? from : i));
	const drop =
		from === undefined || preview?.tab !== undefined
			? undefined
			: placed.find((i) => i.widget === from.widget);
	useMarkedTab(preview?.tab);
	const handle = useStable(
		handlers(
			{
				edit: () => latest.current.edit,
				tab: () => latest.current.tab,
				made: () => madeTab(latest.current.edit, latest.current.tab),
				grid: () => gridRef.current,
				placedAt: (item) => messages.placedAt(item),
				least: (kind) => leastSize(renderers, kind),
			},
			drag,
			show,
		),
	);
	return { gridRef, layout, moving, drop, handle };
}

export type Arranger = ReturnType<typeof useArrange>;
