import {
	type CommandBody,
	type DateRange,
	type DraftResponse,
	savedQuery,
	type Widget,
} from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import useSWR from "swr";
import { dashboardKey, useDashboards } from "../context";
import { updateCommands } from "../Editing";
import type { Messages } from "../messages";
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

/**
 * The widget to write over the tile: what was built, each query without what came from the
 * dashboard (`savedQuery`), so the tile does not take the dashboard's filters twice. The main
 * query's dates are the tile's own unless the person changed them from `arrived`; another
 * query's, which the builder does not edit, are the tile's own.
 */
function written(widget: Widget, before: Widget, arrived: DateRange | undefined): Widget {
	const queries = Object.entries(widget.queries).map(([name, query]) => {
		const was = before.queries[name];
		if (was === undefined) return [name, query] as const;
		return [name, savedQuery(query, was, name === "main" ? arrived : query.time?.range)] as const;
	});
	return { ...widget, queries: Object.fromEntries(queries) };
}

/** The edits that write the chart back over the tile in a draft, refused where the tile is gone. */
function saveEdits(
	draft: DraftResponse,
	at: {
		widgetId: string;
		widget: Widget;
		opened: Widget | undefined;
		arrived: DateRange | undefined;
	},
	messages: Messages,
): CommandBody[] {
	const tile = draft.doc.widgets[at.widgetId];
	if (tile === undefined) throw new NotApplied(messages.exploreTileGone);
	const before = at.opened ?? tile;
	return updateCommands(before, written(at.widget, before, at.arrived), at.widgetId);
}

/**
 * Save to tile, for a chart explored from a tile: offered where the viewer may edit that
 * dashboard (its read says so). A press writes the chart over the tile in the viewer's draft,
 * in one apply, and opens the dashboard there; a refusal is said in words under the button.
 * `arrived` is the range the chart came with: a range left as it came is not written.
 */
export function useSaveToTile(
	from: ExploreFrom | undefined,
	arrived: DateRange | undefined,
	onOpen: OpenDashboard,
) {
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
		try {
			const opened = read.data?.document.widgets[from.widgetId];
			const at = { widgetId: from.widgetId, widget, arrived, opened };
			await writeToDraft(client, from.dashboardId, (d) => saveEdits(d, at, messages), ids);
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
