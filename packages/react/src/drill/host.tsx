import type { DrillOrigin, DrillState, TileResult } from "@derive-to/dashboards-core";
import { createContext, useContext, useMemo } from "react";
import { useDashboards } from "../context";
import { type OpenedMark, type TileDrill, tileDrill } from "./props";

/** What a dashboard's tiles drill through: where a drill into a tile starts, and who opens it. */
export type DrillHost = {
	origin: (widgetId: string) => DrillOrigin;
	/** A drill is opening, from a mark of a tile (`from`) or from the whole tile. */
	onDrill: (state: DrillState, from?: OpenedMark) => void;
};

/** The dashboard's drill host; absent where drilling is off. */
export const DrillHostContext = createContext<DrillHost | null>(null);

/**
 * The mark the drill now open started from, and its tile; absent when none is open or none is
 * known. Known gap: a drill opened from a link was not clicked here, and its state names the
 * step, not the mark, so its tile marks none (docs/react.md).
 */
export const OpenedMarkContext = createContext<{ widgetId: string; mark: OpenedMark } | undefined>(
	undefined,
);

/** A tile's drill for its renderer: absent when drilling is off or the answer does not drill. */
export function useTileDrill(
	widgetId: string,
	result: TileResult | undefined,
): TileDrill | undefined {
	const host = useContext(DrillHostContext);
	const open = useContext(OpenedMarkContext);
	const opened = open?.widgetId === widgetId ? open.mark : undefined;
	const format = useDashboards();
	return useMemo(() => {
		if (host === null || result === undefined || "error" in result) return;
		return tileDrill({
			answer: result,
			origin: host.origin(widgetId),
			// A mark is named as its cell reads: a time in the zone the answer's days are cut in.
			format: { ...format, timeZone: result.receipt.calendar.timezone },
			onDrill: host.onDrill,
			opened,
		});
	}, [host, result, widgetId, format, opened]);
}
