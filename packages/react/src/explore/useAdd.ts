import {
	adopted,
	type CommandBody,
	type DraftResponse,
	type Widget,
} from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { useDashboards } from "../context";
import { listKey } from "../DashboardList";
import { placeFor } from "../Editing";
import { uncertainWrite } from "../write-retry";
import { type Press, pressOf, refusalWords, writeToDraft } from "./write";

/** Where a chart goes: a dashboard the viewer picked, or a new one with the title they gave. */
export type AddTarget = { id: string } | { title: string };

/** Where Explore opens a dashboard after a write: its id, and the tile to show. */
export type OpenDashboard = (dashboardId: string, at: { widgetId: string }) => void;

/** The key a target's state is kept under: a dashboard's id, or the new one's. */
const NEW = "\u0000new";
export const keyOf = (target: AddTarget) => ("id" in target ? target.id : NEW);

/**
 * The edit that adds the chart: on the draft's first tab, in the first free spot at the size a
 * widget added in edit mode takes (`placeFor`). None where the draft has it already, from a
 * press whose answer was lost.
 */
function addEdits(draft: DraftResponse, widget: Widget, press: Press): CommandBody[] {
	const tab = draft.doc.tabs[0];
	if (tab === undefined || press.widgetId in draft.doc.widgets) return [];
	return [
		{ type: "widget.add", tab: tab.id, id: press.widgetId, widget, at: placeFor(tab, widget) },
	];
}

/**
 * Add to dashboard: the list of dashboards, and adding the chart to the viewer's draft of one
 * of them or of a new one, then opening it. Each target says in words why it was refused,
 * beside itself. A press whose answer never came keeps its ids, so pressing again adds nothing
 * twice; one refused starts afresh.
 */
export function useAdd(widget: Widget, open: boolean, onOpen: OpenDashboard) {
	const { client, messages, contextKey } = useDashboards();
	const list = useSWR(open ? listKey(contextKey) : null, () => client.listDashboards());
	const [busy, setBusy] = useState<string>();
	const [said, setSaid] = useState<Readonly<Record<string, string>>>({});
	const presses = useRef(new Map<string, Press>());
	const opening = useRef<Press | undefined>(undefined);
	useEffect(() => {
		if (!open) return;
		return () => {
			opening.current = undefined;
		};
	}, [open]);
	const add = async (target: AddTarget) => {
		const key = keyOf(target);
		if (busy !== undefined) return;
		const press = presses.current.get(key) ?? pressOf(() => crypto.randomUUID(), 1);
		presses.current.set(key, press);
		opening.current = press;
		setBusy(key);
		setSaid(({ [key]: _was, ...rest }) => rest);
		try {
			const opened =
				"id" in target
					? target.id
					: await client.newDashboard({ title: target.title, requestId: press.requestId });
			const own = adopted(widget);
			const draft = await writeToDraft(client, opened, (d) => addEdits(d, own, press), press);
			presses.current.delete(key);
			void list.mutate();
			if (opening.current === press) onOpen(draft.dashboardId, { widgetId: press.widgetId });
		} catch (failure) {
			if (!uncertainWrite(failure)) presses.current.delete(key);
			setSaid((was) => ({ ...was, [key]: refusalWords(failure, messages) }));
		} finally {
			setBusy(undefined);
		}
	};
	return { list, busy, said, add };
}

export type Adding = ReturnType<typeof useAdd>;
