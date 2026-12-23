import type { Doc, Picks, WidgetId } from "@derive-to/dashboards-core";
import { createContext, useMemo } from "react";
import type { BoardFacts, TileEditing } from "./types";

/** What of the dashboard a tile's own rows are read under; none for a tile outside one. */
export const BoardFactsContext = createContext<BoardFacts | undefined>(undefined);

/** A dashboard's facts for its tiles: one value while its filters and the viewer's picks stay. */
export function useBoardFacts(
	dashboardId: string,
	picks: Picks,
	doc: Doc | undefined,
): BoardFacts | undefined {
	const scope = doc?.scope;
	const controls = doc?.controls;
	return useMemo(
		() =>
			scope === undefined || controls === undefined
				? undefined
				: { dashboardId, picks, scope, controls },
		[dashboardId, picks, scope, controls],
	);
}

/** How the tile around is edited; none where the dashboard is only read. */
export type EditingHere = TileEditing<Record<string, unknown>> & {
	widgetId: WidgetId;
	/** Names the tile; none for one whose title is typed on a page of its own. */
	retitle?: (title: string) => void;
};
export const TileEditingContext = createContext<EditingHere | undefined>(undefined);

/** Every row a tile brought itself, as a file's lines: what its frame offers to save. */
export type OwnFile = () => Promise<string[][]>;

/** Tells the frame around a tile that its own rows can be saved as a file, or no longer. */
export const OwnFileContext = createContext<(file?: OwnFile) => void>(() => {
	// Outside a frame there is no menu to offer it in.
});
