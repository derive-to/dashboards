import type { AnswerDrill, DrillOrigin, DrillState, TileResult } from "@derive-to/dashboards-core";
import { createContext, useContext, useEffect, useMemo } from "react";
import { useDashboards } from "../context";
import type { ItemOptions } from "./Items";
import { type OpenedMark, type TileDrill, tileDrill } from "./props";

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
	serve?: (widgetId: string, from: OpenedMark | undefined) => void;
	/** The mark clicked on a tile while the server was asked for it, taken once. */
	served?: (widgetId: string) => { from: OpenedMark | undefined } | undefined;
};

/** A drill to draw a local answer's marks with: its clicks ask the server (`DrillHost.serve`). */
const LOCAL_DRILL: AnswerDrill = { execution: "local", answer: "local" };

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
	(_state: DrillState, from?: OpenedMark): void => {
		host.serve?.(widgetId, from);
	};

/** Whether a tile's answer is the server's, sealed for drilling. */
const sealed = (result: TileResult | undefined) =>
	result !== undefined && !("error" in result) && result.drill !== undefined;

/** Opens the mark clicked on a tile while it was answered here, once the server's sealed answer is in. */
function openServed(
	host: DrillHost | null,
	widgetId: string,
	result: TileResult | undefined,
	drill: TileDrill | undefined,
): void {
	if (drill === undefined || host === null || !sealed(result)) return;
	const clicked = host.served?.(widgetId);
	if (clicked === undefined) return;
	const row = clicked.from?.row;
	drill.open(typeof row === "number" ? row : undefined, clicked.from?.entry);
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
		return tileDrill({
			answer: local ? { ...result, drill: LOCAL_DRILL } : result,
			origin: host.origin(widgetId),
			// A mark is named as its cell reads: a time in the zone the answer's days are cut in.
			format: { ...format, timeZone: result.receipt.calendar.timezone },
			onDrill: local ? servedOnClick(host, widgetId) : host.onDrill,
			opened,
			onOrder: (marks) => {
				host.onOrder?.(widgetId, marks);
			},
		});
	}, [host, result, widgetId, format, opened]);
	// The server's answer of a tile clicked while it was answered here: open what was clicked.
	useEffect(() => {
		openServed(host, widgetId, result, drill);
	}, [drill, host, result, widgetId]);
	return drill;
}
