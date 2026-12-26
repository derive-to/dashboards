import type { DashboardResponse, PublishResponse } from "@derive-to/dashboards-core";
import { useEffect, useRef } from "react";
import useSWR, { unstable_serialize, useSWRConfig } from "swr";
import { dashboardKey, useDashboards } from "./context";
import { LIST_KEY } from "./DashboardList";
import { type DraftClosed, useDraft } from "./draft";
import { DashboardsError } from "./errors";
import { signedOut } from "./failure-words";
import type { OpenWith } from "./opening";

/**
 * The dashboard as stored, and the viewer's draft of it once they start editing. The viewer's
 * own new dashboard has nothing published, so it opens straight into its draft. Publishing,
 * discarding or restoring refreshes the dashboard and the list.
 */
export type DashboardEvents = {
	/** A draft was published: the new version, for the host to log or announce. */
	onPublish?: ((published: PublishResponse) => void) | undefined;
	/** An earlier version was made the newest: what a page keeps of the dashboard (its title) is old. */
	onRestore?: ((made: { version: number; restored: number }) => void) | undefined;
	/** The dashboard went: never published and discarded with its draft, or deleted. The host can open another. */
	onRemoved?: (() => void) | undefined;
	/** A version was copied into a new dashboard, which the host can open by its id. */
	onCopied?: ((dashboardId: string) => void) | undefined;
};

/** Starts the draft once, when `should` first holds: the viewer's own unpublished dashboard. */
export function useOpenOnce(should: boolean, start: () => Promise<boolean>) {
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
		/** May delete it for everyone: `manage`, and the client can ask. */
		canManage: editable && data?.can.manage === true,
	};
}

/** What tiles are asked for by: the version shown, and whether the server reads them in one request of two parts. */
const answeredBy = (data: DashboardResponse | undefined) => ({
	version: data?.version ?? 0,
	inTwoParts: data?.tilesAfter === true,
});

/** Why a read failed with nothing to show, when the handler said: its code and message. */
function failureOf(loaded: { data?: unknown; error?: unknown }): DashboardsError | undefined {
	return loaded.data === undefined && loaded.error instanceof DashboardsError
		? loaded.error
		: undefined;
}

/** Whether a read failed because the handler, or what stands before it, said no. */
const refusal = (error: unknown) => error instanceof DashboardsError && error.status < 500;

/**
 * The read under the context now was refused (`CONTEXT_FORBIDDEN`, `FORBIDDEN`, a context too
 * large): the last context's dashboard is not shown in its place, as if the server were only out
 * of reach. A failure of the server itself (5xx) keeps it.
 */
const refusedNow = (loaded: { error?: unknown }, current: boolean) =>
	!current && refusal(loaded.error);

/**
 * Whether the dashboard shown was read under this context, not the last one kept on screen
 * meanwhile: only then are its tiles asked for and its rights acted on. One the host gave as
 * already read stands for a read until the server refuses it.
 */
function readUnder(
	loaded: { data?: unknown; error?: unknown },
	serialized: string,
	at: {
		cache: { get(key: string): { data?: unknown } | undefined };
		fallback: Record<string, unknown>;
	},
): boolean {
	const read =
		at.cache.get(serialized)?.data !== undefined ||
		(at.fallback[serialized] !== undefined && !refusal(loaded.error));
	return loaded.data !== undefined && read;
}

/** A dashboard read and edited on its own, for a host that lays its tiles out itself. */
export const useDashboard = (
	id: string,
	events: DashboardEvents,
	editable: boolean,
	onClosed?: (closed: DraftClosed) => void,
) => useOpenedDashboard(id, events, { editable, onClosed });

/** `useDashboard`, whose first read may ask for more in the same request. */
export function useOpenedDashboard(
	id: string,
	events: DashboardEvents,
	{
		editable,
		onClosed,
		opensWith,
	}: {
		editable: boolean;
		onClosed?: ((closed: DraftClosed) => void) | undefined;
		/** What the first read asks for in the same request. */
		opensWith?: OpenWith | undefined;
	},
) {
	const { reads, contextKey, memory } = useDashboards();
	const { mutate, cache, fallback } = useSWRConfig();
	// A viewer who is signed out stays so until they sign in again, so the read is not asked
	// again on a timer; coming back to the page or online still asks. Under a new context the
	// dashboard read for the last one stays on screen until the new one is in.
	const key = dashboardKey(id, contextKey);
	const loaded = useSWR(key, () => reads.dashboard(id, opensWith), {
		shouldRetryOnError: (error) => !signedOut(error),
		keepPreviousData: true,
	});
	// A viewer turned away from the dashboard is not shown its tiles' answers by coming back to it.
	const refused = refusal(loaded.error);
	useEffect(() => {
		if (refused) memory?.clear();
	}, [refused, memory]);
	const current = readUnder(loaded, unstable_serialize(key), { cache, fallback });
	const refresh = () => {
		void loaded.mutate();
		void mutate(LIST_KEY);
	};
	const edit = useDraft(id, (closed) => {
		if (closed.published === undefined || closed.live === null) refresh();
		else {
			void loaded.mutate(closed.live, { revalidate: false });
			void mutate(LIST_KEY);
		}
		onClosed?.(closed);
		tell(events, closed);
	});
	useOpenOnce(editable && loaded.data?.unpublished === true, edit.start);
	const shown = refusedNow(loaded, current) ? { ...loaded, data: undefined } : loaded;
	return {
		...readState(shown, current),
		doc: edit.draft?.doc ?? readDoc(shown.data),
		/** The live dashboard as saved, what an earlier version is compared with. */
		saved: shown.data?.document,
		...rights(current ? loaded.data : undefined, editable),
		...answeredBy(loaded.data),
		edit,
		refresh,
	};
}

/** The document read, as its reader sees it. */
const readDoc = (data: DashboardResponse | undefined) => data?.shown ?? data?.document;

/** How the read of a dashboard stands: failed, out of reach, signed out, missing, or switching. */
function readState(
	loaded: { data?: unknown; error?: unknown; isValidating: boolean },
	current: boolean,
) {
	return {
		// Failed with nothing to show; with a dashboard already read, it stays and `unreachable` says so.
		error: loaded.error !== undefined && loaded.data === undefined,
		/** Why it failed, when the handler said: its code and message, for whoever can act on it. */
		failure: failureOf(loaded),
		unreachable: loaded.error !== undefined && loaded.data !== undefined,
		/** It could not be read again because the viewer is signed out. */
		signedOut: signedOut(loaded.error),
		/** The dashboard is not there for this viewer: not published yet, removed, or not theirs. */
		missing: loaded.error instanceof DashboardsError && loaded.error.code === "NOT_FOUND",
		/** It was read under the provider's context now (`useTiles` waits for that). */
		current,
		/**
		 * The one shown is the last context's, and this one's is on its way. A read equal to the
		 * one shown changes no data: its end is what draws again, so this is always read.
		 */
		switching: !current && loaded.isValidating,
	};
}
