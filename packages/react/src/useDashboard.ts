import type { DashboardResponse, PublishResponse } from "@derive-to/dashboards-core";
import { useEffect, useRef } from "react";
import useSWR, { useSWRConfig } from "swr";
import { dashboardKey, useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import { type DraftClosed, useDraft } from "./draft";
import { DashboardsError } from "./errors";
import { turnedAway } from "./failure-words";

/**
 * The dashboard as stored, and the viewer's draft of it once they start editing. The viewer's
 * own new dashboard has nothing published, so it opens straight into its draft. Publishing,
 * discarding or restoring refreshes the dashboard and the list.
 */
export type DashboardEvents = {
	/** A draft was published: the new version, for the host to log or announce. */
	onPublish?: ((published: PublishResponse) => void) | undefined;
	/** A dashboard never published was discarded with its draft, so the host can open another. */
	onRemoved?: (() => void) | undefined;
	/** A version was copied into a new dashboard, which the host can open by its id. */
	onCopied?: ((dashboardId: string) => void) | undefined;
};

/** Starts the draft once, when `should` first holds: the viewer's own unpublished dashboard. */
function useOpenOnce(should: boolean, start: () => Promise<boolean>) {
	const opened = useRef(false);
	useEffect(() => {
		if (!should || opened.current) return;
		opened.current = true;
		void start();
	}, [should, start]);
}

/** Tells the host how a draft closed. */
function tell(events: DashboardEvents, closed: DraftClosed) {
	if (closed.published !== undefined) events.onPublish?.(closed.published);
	if (closed.removed) events.onRemoved?.();
}

/** The version shown, and what this viewer may do here, which `editable={false}` turns off. */
function rights(data: DashboardResponse | undefined, editable: boolean) {
	return {
		version: data?.version ?? 0,
		canEdit: editable && data?.can.edit === true,
		waiting: editable && data?.hasDraft === true,
		/** Made by this viewer and never published: discarding its draft deletes it. */
		unpublished: data?.unpublished === true,
	};
}

/** Why a read failed with nothing to show, when the handler said: its code and message. */
function failureOf(loaded: { data?: unknown; error?: unknown }): DashboardsError | undefined {
	return loaded.data === undefined && loaded.error instanceof DashboardsError
		? loaded.error
		: undefined;
}

export function useDashboard(
	id: string,
	events: DashboardEvents,
	editable: boolean,
	onClosed?: (closed: DraftClosed) => void,
) {
	const { client } = useDashboards();
	const { mutate } = useSWRConfig();
	// A viewer a sign-in layer turned away stays turned away until they sign in again, so the
	// read is not asked again on a timer; coming back to the page or online still asks.
	const loaded = useSWR(dashboardKey(id), () => client.getDashboard(id), {
		shouldRetryOnError: (error) => !turnedAway(error),
	});
	const refresh = () => {
		void loaded.mutate();
		void mutate(LIST_KEY);
	};
	const edit = useDraft(id, (closed) => {
		refresh();
		onClosed?.(closed);
		tell(events, closed);
	});
	useOpenOnce(editable && loaded.data?.unpublished === true, edit.start);
	return {
		// Failed with nothing to show; with a dashboard already read, it stays and `unreachable` says so.
		error: loaded.error !== undefined && loaded.data === undefined,
		/** Why it failed, when the handler said: its code and message, for whoever can act on it. */
		failure: failureOf(loaded),
		unreachable: loaded.error !== undefined && loaded.data !== undefined,
		/** It could not be read again because a sign-in layer turned the viewer away. */
		signedOut: turnedAway(loaded.error),
		/** The dashboard is not there for this viewer: not published yet, removed, or not theirs. */
		missing: loaded.error instanceof DashboardsError && loaded.error.code === "NOT_FOUND",
		doc: edit.draft?.doc ?? loaded.data?.document,
		...rights(loaded.data, editable),
		edit,
		refresh,
	};
}
