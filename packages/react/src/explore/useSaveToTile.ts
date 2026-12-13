import {
	type CommandBody,
	type DateRange,
	type DraftResponse,
	editedDisplayIssues,
	reduceAll,
	savedQuery,
	type Widget,
	widgetEdits,
} from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import useSWR from "swr";
import { dashboardKey, useDashboards } from "../context";

import { uncertainWrite } from "../write-retry";
import type { OpenDashboard } from "./useAdd";
import { NotApplied, type Press, pressOf, refusalWords, writeToDraft } from "./write";

/** The tile a chart was explored from. */
export type ExploreFrom = {
	dashboardId: string;
	widgetId: string;
	/** The dashboard's title and the tile's, to say where the chart came from; left out, it says "a dashboard tile". */
	dashboardTitle?: string;
	widgetTitle?: string;
};

type Arrival = {
	from: ExploreFrom | undefined;
	opened: Widget | undefined;
	supplied: boolean;
	range: DateRange | undefined;
};

/**
 * Save to tile, for a chart explored from a tile: offered where the viewer may edit that
 * dashboard (its read says so). A press writes the chart over the tile in the viewer's draft,
 * in one apply, and opens the dashboard there; a refusal is said in words under the button.
 * `arrival.range` is the range the chart came with: a range left as it came is not written.
 */
export function useSaveToTile(arrival: Arrival, onOpen: OpenDashboard) {
	const { from } = arrival;
	const { client, messages, contextKey } = useDashboards();
	const read = useSWR(from === undefined ? null : dashboardKey(from.dashboardId, contextKey), () =>
		from === undefined ? undefined : client.getDashboard(from.dashboardId),
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const press = useRef<Press | undefined>(undefined);
	const save = async (widget: Widget) => {
		if (from === undefined || busy) return;
		const ids =
			press.current ?? pressOf(() => crypto.randomUUID(), 1 + Object.keys(widget.queries).length);
		press.current = ids;
		setBusy(true);
		setError(undefined);
		const edits = (draft: DraftResponse): CommandBody[] => {
			const { widgetId } = from;
			const tile = draft.doc.widgets[widgetId];
			if (tile === undefined) throw new NotApplied(messages.exploreTileGone);
			// A host can supply a whole replacement. Once edited, only the changes from its own base travel.
			const edited = widgetEdits(arrival.opened ?? tile, widget, widgetId);
			const requested =
				arrival.supplied && edited.length === 0 ? widgetEdits(tile, widget, widgetId) : edited;
			const changes = requested.map((edit) => {
				if (edit.type !== "widget.setQuery") return edit;
				const stored = tile.queries[edit.name];
				if (!stored) return edit;
				const range = edit.name === "main" ? arrival.range : edit.query.time?.range;
				return { ...edit, query: savedQuery(edit.query, stored, range) };
			});
			const saved = reduceAll(draft.doc, changes);
			const chosen = { ...draft.doc, widgets: { [widgetId]: widget } };
			if (
				!saved.ok ||
				editedDisplayIssues(chosen, saved.doc, undefined, new Set([widgetId])).length > 0
			)
				throw new NotApplied(messages.exploreOutOfDate);
			return changes;
		};
		try {
			await writeToDraft(client, from.dashboardId, edits, ids);
			press.current = undefined;
			onOpen(from.dashboardId, { widgetId: from.widgetId });
		} catch (failure) {
			if (!uncertainWrite(failure) || failure instanceof NotApplied) press.current = undefined;
			setError(failure instanceof NotApplied ? failure.words : refusalWords(failure, messages));
		} finally {
			setBusy(false);
		}
	};
	return {
		/** Offered: the chart came from a tile of a dashboard this viewer may edit. */
		offered: from !== undefined && read.data?.can.edit === true,
		busy,
		error,
		save,
	};
}

export type Saving = ReturnType<typeof useSaveToTile>;
