import type { AnswerDrill, DrillOrigin, DrillState, TileResult } from "@derive-to/dashboards-core";
import { createContext, useContext, useEffect, useMemo } from "react";
import { useDashboards } from "../context";
import type { ItemOptions } from "./Items";
import { type OpenedMark, type TileDrill, tileDrill } from "./props";
import { drillFrom } from "./state";

/** What a dashboard's tiles drill through: where a drill into a tile starts, and who opens it. */
export type DrillHost = {
	origin: (widgetId: string) => DrillOrigin;
	/** A drill is opening, from a mark of a tile (`from`) or from the whole tile. */
	onDrill: (state: DrillState, from?: OpenedMark) => void;
	/** The drill open moves to the mark beside its own: in its place, not a step Back undoes. */
	onStep?: (state: DrillState, from: OpenedMark) => void;
	/** A tile's renderer says the order it reads its marks in. */
	onOrder?: (widgetId: string, marks: readonly OpenedMark[]) => void;
	/** The drill open closes, as Back would leave it: for a host that opens an item elsewhere. */
	close?: () => void;
	/** How an item opens (the host's own page of it), for a tile that lists its records in place. */
	items?: ItemOptions;
	/**
	 * A click on a tile answered in the browser (`local`), which the server has not sealed: the
	 * server is asked for the tile, and the drill opens from the mark clicked once it answers.
	 */
	serve?: (widgetId: string, click: Click) => void;
	/** The click on a tile while the server was asked for it, taken once. */
	served?: (widgetId: string) => Click | undefined;
};

/** A click on a tile answered in the browser: the mark clicked, and the view it opens on. */
export type Click = {
	from: OpenedMark | undefined;
	view: DrillState["view"];
	/** The line the whole tile was opened on, where no mark was: its Rows. */
	entry?: string | undefined;
};

/** The records in place of a tile answered in the browser: none, until the server seals it. */
// oxlint-disable-next-line unicorn/no-useless-undefined -- `items` says "none" as undefined.
const noItems = (): DrillState | undefined => undefined;

/**
 * A drill to draw a local answer's marks with, each of its parts as the answer has them: its
 * clicks ask the server (`DrillHost.serve`), whose sealed answer opens them.
 */
function localDrill(result: Extract<TileResult, { receipt: unknown }>): AnswerDrill {
	const part = { answer: "local" };
	return {
		execution: "local",
		...part,
		...(result.compare === undefined ? {} : { previous: part }),
		...(result.whole === undefined ? {} : { whole: part }),
		...(result.compare?.whole === undefined ? {} : { previousWhole: part }),
	};
}

/** The dashboard's drill host; absent where drilling is off. */
export const DrillHostContext = createContext<DrillHost | null>(null);

/** The drill is in a host's own panel (`drillIn`), which already has the whole screen on a phone. */
export const InHostPanel = createContext(false);

/**
 * The mark the drill now open started from, and its tile; absent when none is open or none is
 * known. A click's mark is kept with its drill; a drill no click here opened (a link) is of
 * the row its first step names, where exactly one row is so named (`named-mark.ts`).
 */
export const OpenedMarkContext = createContext<{ widgetId: string; mark: OpenedMark } | undefined>(
	undefined,
);

/** Whether a tile was answered in the browser, unsealed: it draws its marks as any tile's, and a click asks the server. */
const answeredHere = (result: Extract<TileResult, { receipt: unknown }>) =>
	result.drill === undefined && result.receipt.answeredBy === "local";

/** A click on a tile answered in the browser: the server is asked for it, and the mark kept. */
const servedOnClick =
	(host: DrillHost, widgetId: string) =>
	(state: DrillState, from?: OpenedMark): void => {
		host.serve?.(widgetId, { from, view: state.view, entry: state.entry });
	};

/** Whether a tile's answer is the server's, sealed for drilling. */
const sealed = (result: TileResult | undefined) =>
	result !== undefined && !("error" in result) && result.drill !== undefined;

/** Opens the mark clicked on a tile while it was answered here, once the server's sealed answer is in. */
function openServed(
	host: DrillHost | null,
	widgetId: string,
	result: TileResult | undefined,
): void {
	// A new answer that is not the server's (a pick drawn here, a refusal) drops a click on the last.
	const clicked = host?.served?.(widgetId);
	if (host === null || clicked === undefined || !sealed(result)) return;
	const drill = result !== undefined && "drill" in result ? result.drill : undefined;
	const state = drillFrom(host.origin(widgetId), drill, clickedAt(clicked));
	if (state !== undefined) host.onDrill(state, clicked.from);
}

/** Where a click on a tile answered here opens: its mark's row, its line, the view it asked. */
function clickedAt(clicked: Click) {
	const { from, view } = clicked;
	const entry = from?.entry ?? clicked.entry;
	return {
		...(from === undefined ? {} : { row: from.row }),
		...(entry === undefined ? {} : { entry }),
		view,
	};
}

/** A tile's drill for its renderer: absent when drilling is off or the answer does not drill. */
export function useTileDrill(
	widgetId: string,
	result: TileResult | undefined,
): TileDrill | undefined {
	const host = useContext(DrillHostContext);
	const open = useContext(OpenedMarkContext);
	const opened = open?.widgetId === widgetId ? open.mark : undefined;
	const format = useDashboards();
	const drill = useMemo(() => {
		if (host === null || result === undefined || "error" in result) return;
		const local = answeredHere(result);
		if (local && host.serve === undefined) return;
		const made = tileDrill({
			answer: local ? { ...result, drill: localDrill(result) } : result,
			origin: host.origin(widgetId),
			// A mark is named as its cell reads: a time in the zone the answer's days are cut in.
			format: { ...format, timeZone: result.receipt.calendar.timezone },
			onDrill: local ? servedOnClick(host, widgetId) : host.onDrill,
			opened,
			onOrder: (marks) => {
				host.onOrder?.(widgetId, marks);
			},
		});
		// No records in place from an answer the server has not sealed: they open from a click.
		return local && made !== undefined ? { ...made, items: noItems } : made;
	}, [host, result, widgetId, format, opened]);
	// The server's answer of a tile clicked while it was answered here: open what was clicked.
	useEffect(() => {
		openServed(host, widgetId, result);
	}, [host, result, widgetId]);
	return drill;
}
