import type { DrillOrigin, DrillState, TileAnswer, TileResult } from "@derive-to/dashboards-core";
import { createContext, useContext, useEffect, useMemo } from "react";
import { useDashboards } from "../context";
import { leadOf } from "../tile-queries";
import type { ItemOptions } from "./Items";
import { type OpenedMark, type TileDrill, tileDrill } from "./props";
import { type Click, isLocalDrill, resealed } from "./served";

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
	/** A click taken from `served` opened nothing: the server's answer no longer has what was clicked. */
	missed?: (widgetId: string) => void;
};

/** The records in place of a tile answered in the browser: none, until the server seals it. */
// oxlint-disable-next-line unicorn/no-useless-undefined -- `items` says "none" as undefined.
const noItems = (): DrillState | undefined => undefined;

/** The tiles whose click waits for the server's answer (`DrillHost.serve`): each is busy until it opens or is dropped. */
export const DrillWaiting = createContext<ReadonlySet<string>>(new Set());

/** The dashboard's drill host; absent where drilling is off. */
export const DrillHostContext = createContext<DrillHost | null>(null);

/** The drill is in a host's own panel (`panelIn`), which already has the whole screen on a phone. */
export const InHostPanel = createContext(false);

/**
 * The mark the drill now open started from, and its tile; absent when none is open or none is
 * known. A click's mark is kept with its drill; a drill no click here opened (a link) is of
 * the row its first step names, where exactly one row is so named (`named-mark.ts`).
 */
export const OpenedMarkContext = createContext<{ widgetId: string; mark: OpenedMark } | undefined>(
	undefined,
);

type Answered = Extract<TileResult, { receipt: unknown }>;

/** Whether a tile was answered in the browser: it draws its marks as any tile's, and a click asks the server. */
const answeredHere = (result: Answered) => isLocalDrill(result.drill);

/** A click on a tile answered in the browser: the server is asked for it, and the click kept. */
const servedOnClick =
	(host: DrillHost, widgetId: string, answer: Answered) =>
	(state: DrillState, from?: OpenedMark): void => {
		host.serve?.(widgetId, { state, from, answer });
	};

/** Whether a tile's answer is the server's, sealed for drilling. */
const sealed = (result: TileResult | undefined): result is Answered =>
	result !== undefined &&
	!("error" in result) &&
	result.drill !== undefined &&
	!answeredHere(result);

/** Whether a tile's answer is the server's, sealed or not: not a refusal, not drawn here. */
const fromServer = (result: TileResult | undefined): result is Answered =>
	result !== undefined && !("error" in result) && !answeredHere(result);

/** Opens the mark clicked on a tile while it was answered here, once the server's sealed answer is in. */
export function openServed(
	host: DrillHost | null,
	widgetId: string,
	result: TileResult | undefined,
): void {
	// A new answer that is not the server's (a pick drawn here, a refusal) drops a click on the last;
	// the server's answer with no drill (the tile no longer drills) opens nothing, and says so.
	const clicked = host?.served?.(widgetId);
	if (host === null || clicked === undefined) return;
	if (!sealed(result)) {
		if (fromServer(result)) host.missed?.(widgetId);
		return;
	}
	const opened = resealed(clicked, originOf(host, widgetId, result), result);
	if (opened === undefined) host.missed?.(widgetId);
	else host.onDrill(opened.state, opened.from);
}

/** Where a drill into a tile starts: at the query its answer is to, named where it is not "main". */
function originOf(host: DrillHost, widgetId: string, answer: TileAnswer): DrillOrigin {
	const origin = host.origin(widgetId);
	const query = leadOf(answer);
	return origin.kind === "dashboard" && query !== "main" ? { ...origin, query } : origin;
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
			answer: result,
			origin: originOf(host, widgetId, result),
			// A mark is named as its cell reads: a time in the zone the answer's days are cut in.
			format: { ...format, timeZone: result.receipt.calendar.timezone },
			onDrill: local ? servedOnClick(host, widgetId, result) : host.onDrill,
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
