import type { DrillOrigin, DrillState, TileResult } from "@derive-to/dashboards-core";
import { createContext, useContext, useMemo } from "react";
import { useDashboards } from "../context";
import { type TileDrill, tileDrill } from "./props";

/** What a dashboard's tiles drill through: where a drill into a tile starts, and who opens it. */
export type DrillHost = {
	origin: (widgetId: string) => DrillOrigin;
	onDrill: (state: DrillState) => void;
};

/** The dashboard's drill host; absent where drilling is off. */
export const DrillHostContext = createContext<DrillHost | null>(null);

/** A tile's drill for its renderer: absent when drilling is off or the answer does not drill. */
export function useTileDrill(
	widgetId: string,
	result: TileResult | undefined,
): TileDrill | undefined {
	const host = useContext(DrillHostContext);
	const format = useDashboards();
	return useMemo(() => {
		if (host === null || result === undefined || "error" in result) return;
		return tileDrill({
			answer: result,
			origin: host.origin(widgetId),
			// A mark is named as its cell reads: a time in the zone the answer's days are cut in.
			format: { ...format, timeZone: result.receipt.calendar.timezone },
			onDrill: host.onDrill,
		});
	}, [host, result, widgetId, format]);
}
