import { useEffect, useRef } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import { useDraft } from "./draft";

/**
 * The dashboard as stored, and the viewer's draft of it once they start editing. The viewer's
 * own new dashboard has nothing published, so it opens straight into its draft. Publishing,
 * discarding or restoring refreshes the dashboard and the list.
 */
export function useDashboard(id: string, onRemoved: (() => void) | undefined) {
	const { client } = useDashboards();
	const { mutate } = useSWRConfig();
	const loaded = useSWR(["dd-dashboard", id], () => client.dashboard(id));
	const refresh = () => {
		void loaded.mutate();
		void mutate(LIST_KEY);
	};
	const edit = useDraft(id, ({ removed }) => {
		refresh();
		if (removed) onRemoved?.();
	});
	const unpublished = loaded.data?.unpublished === true;
	const opened = useRef(false);
	const { start } = edit;
	useEffect(() => {
		if (!unpublished || opened.current) return;
		opened.current = true;
		void start();
	}, [unpublished, start]);
	return {
		error: loaded.error !== undefined,
		doc: edit.draft?.doc ?? loaded.data?.document,
		version: loaded.data?.version ?? 0,
		canEdit: loaded.data?.can.edit === true,
		waiting: loaded.data?.hasDraft === true,
		edit,
		refresh,
	};
}
