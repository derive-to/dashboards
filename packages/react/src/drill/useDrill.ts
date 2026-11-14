import type {
	DrillAnswer,
	DrillItem,
	DrillItemsView,
	DrillState,
	DrillSummary,
	DrillView,
} from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { DashboardsClient } from "../client";
import { useDashboards } from "../context";
import {
	type DrillChange,
	type DrillHistory,
	deeper,
	drillKey,
	onEntry,
	pathKey,
	upTo,
} from "./state";

/** Whether a view needs the summary read with it: to pick the first view, or to explain a formula. */
const needsSummary = (view: DrillView) =>
	(view.by === "breakdown" && view.member === undefined) || view.by === "explanation";

/**
 * Reads a drill for one state: each read aborts when the state moves on (the server then
 * cancels its statements), and a path whose summary is known reads its next view without it.
 */
function useAsk(client: DashboardsClient, scope: string, known: Map<string, DrillSummary>) {
	const running = useRef<AbortController | undefined>(undefined);
	const paging = useRef<AbortController | undefined>(undefined);
	const mounted = useRef(false);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			// Only a real unmount aborts: React may unmount and mount again at once (Strict Mode, a
			// moved subtree), and aborting then would show the read as failed.
			queueMicrotask(() => {
				if (mounted.current) return;
				running.current?.abort();
				paging.current?.abort();
			});
		};
	}, []);
	// A new step or view stops both the read it replaces and any page still loading for it; a
	// page stops the page before it.
	const begin = (page: unknown) => {
		const stop = new AbortController();
		paging.current?.abort();
		if (page === undefined) {
			running.current?.abort();
			running.current = stop;
		} else paging.current = stop;
		return stop;
	};
	return async (state: DrillState, page?: { after: string }): Promise<DrillAnswer> => {
		const stop = begin(page);
		const have = known.get(`${scope}|${pathKey(state)}`);
		const skip = have !== undefined && (page !== undefined || !needsSummary(state.view));
		const answer = await client.drill(
			{ state, ...(page === undefined ? {} : { page }), ...(skip ? { summary: false } : {}) },
			stop.signal,
		);
		if (answer.summary !== undefined)
			known.set(`${scope}|${pathKey(answer.state)}`, answer.summary);
		return answer.summary === undefined && have !== undefined
			? { ...answer, summary: have }
			: answer;
	};
}

type Pages = { key: string; views: DrillItemsView[]; failed?: Error };

/** The pages of Items read past the first, for one drill and one viewer. */
function useMorePages(
	key: string,
	state: DrillState | undefined,
	first: DrillItemsView | undefined,
	ask: ReturnType<typeof useAsk>,
) {
	const [pages, setPages] = useState<Pages>({ key: "", views: [] });
	const [loading, setLoading] = useState(false);
	// Later pages belong to the first page they continued: a refresh reads a new first page (its
	// cursor is sealed anew), so the pages read after the old one are dropped, not shown with it.
	const chain = `${key}|${first?.next ?? ""}`;
	const mine = pages.key === chain ? pages : { key: chain, views: [] };
	const last = mine.views.at(-1) ?? first;
	const more = async () => {
		if (state === undefined || last?.next === undefined || loading) return;
		setLoading(true);
		try {
			const answer = await ask(state, { after: last.next });
			// An answer for another drill or viewer than the one shown now is dropped.
			const view = answer.view;
			if (view.by === "items")
				setPages((p) =>
					p.key !== chain && p.key !== "" ? p : { key: chain, views: [...mine.views, view] },
				);
		} catch (error) {
			setPages({ ...mine, failed: error instanceof Error ? error : new Error(String(error)) });
		} finally {
			setLoading(false);
		}
	};
	const items: DrillItem[] = [first, ...mine.views].flatMap((v) => v?.items ?? []);
	return {
		items,
		more,
		hasMore: last?.next !== undefined,
		loadingMore: loading,
		...(mine.failed === undefined ? {} : { moreError: mine.failed }),
	};
}

/**
 * When the server normalizes a state (seals a clicked row, picks the first view, drops a step
 * that fixed a field twice), the host is told, and the answer it already has serves the new
 * state too.
 */
function useNormalized(
	scope: string,
	state: DrillState | undefined,
	answer: DrillAnswer | undefined,
	onChange: DrillChange,
) {
	const { mutate } = useSWRConfig();
	const latest = useRef(onChange);
	latest.current = onChange;
	useEffect(() => {
		if (state === undefined || answer === undefined) return;
		const normal = drillKey(answer.state);
		if (normal === drillKey(state)) return;
		void mutate(["dd-drill", scope, normal], answer, { revalidate: false });
		latest.current(answer.state, "replace");
	}, [scope, state, answer, mutate]);
}

export type DrillOptions = { state: DrillState | undefined; onStateChange: DrillChange };

/** The moves a person makes in a drill, each told to the host as the next state. */
function movesOf(state: DrillState | undefined, move: DrillChange) {
	const at = (next: (s: DrillState) => DrillState, history: DrillHistory) => {
		if (state !== undefined) move(next(state), history);
	};
	return {
		setView: (view: DrillView) => {
			at((s) => ({ ...s, view }), "replace");
		},
		open: (selection: string) => {
			at((s) => deeper(s, selection), "push");
		},
		goTo: (steps: number) => {
			at((s) => upTo(s, steps), "push");
		},
		/** Another line of the tile: a formula's part, drilled on its own. */
		openEntry: (entry: string) => {
			at((s) => onEntry(s, entry), "push");
		},
		/** A drill the server sealed (a formula's part in its own scope), opened as it is. */
		openState: (next: DrillState) => {
			move(next, "push");
		},
		/** One step up; at the first step, Back closes the drill. */
		back: () => {
			const steps = state?.path.length ?? 0;
			if (steps > 1) at((s) => upTo(s, steps - 1), "push");
			else move(undefined, "push");
		},
		close: () => {
			move(undefined, "push");
		},
	};
}

/** Whether the answer is on its way, here, or failed. */
function statusOf(asked: { data?: unknown; error?: unknown }): "loading" | "ready" | "error" {
	// An answer already shown stays through a failed refresh; an error with nothing to show is one.
	if (asked.data !== undefined) return "ready";
	return asked.error === undefined ? "loading" : "error";
}

/**
 * The drill controller every drill UI sits on, `<DrillPanel>` included: the drill's answer for
 * its state, and the moves a person makes (another view, a step deeper, Back, a breadcrumb,
 * close), each told to the host as the next state with whether Back should undo it. Headless:
 * no markup or styles. The state is the host's (in its URL, say); the controller never writes
 * history itself. Its answers are cached per viewer and client (`viewerKey` on the provider),
 * and a read the person moved on from is aborted.
 */
export function useDrill({ state, onStateChange }: DrillOptions) {
	const { client, cacheScope } = useDashboards();
	const known = useRef(new Map<string, DrillSummary>());
	const ask = useAsk(client, cacheScope, known.current);
	const key = state === undefined ? null : (["dd-drill", cacheScope, drillKey(state)] as const);
	const asked = useSWR(key, () =>
		state === undefined ? Promise.reject(new Error("No drill.")) : ask(state),
	);
	const { answer, updating } = useSteady(state, asked.data);
	useNormalized(cacheScope, state, asked.data, onStateChange);
	const shown = answer?.view;
	const itemsView = shown?.by === "items" ? shown : undefined;
	const pages = useMorePages(`${cacheScope}|${key?.[2] ?? ""}`, state, itemsView, ask);
	return {
		state,
		answer,
		...answered(answer),
		view: state?.view,
		items: { ...pages, view: itemsView },
		status: updating ? ("ready" as const) : statusOf(asked),
		/** A new view of the same step is loading: the last one stays, its controls with it. */
		updating,
		error: asked.error instanceof Error ? asked.error : undefined,
		// Refresh reads everything again: the known summary of this step is dropped first, so new
		// rows never sit beside the count they were read before.
		retry: () => {
			if (state !== undefined) known.current.delete(`${cacheScope}|${pathKey(state)}`);
			void asked.mutate();
		},
		...movesOf(state, onStateChange),
	};
}

/** Where a drill stands: its origin and path, not its view. */
const stepOf = (state: DrillState) =>
	JSON.stringify([state.origin, state.execution, state.path, state.entry ?? null]);

/**
 * The answer to show: the new one, or while a new view of the same step loads (another field,
 * a search, Only), the last one, so the controls a person is using stay where they are.
 */
function useSteady(state: DrillState | undefined, fresh: DrillAnswer | undefined) {
	const last = useRef<{ step: string; answer: DrillAnswer } | undefined>(undefined);
	const step = state === undefined ? undefined : stepOf(state);
	if (fresh !== undefined && step !== undefined) last.current = { step, answer: fresh };
	const held =
		fresh === undefined && last.current?.step === step ? last.current?.answer : undefined;
	return { answer: fresh ?? held, updating: held !== undefined };
}

/** What an answer shows: its summary, its breadcrumbs, its view. */
const answered = (answer: DrillAnswer | undefined) => ({
	summary: answer?.summary,
	path: answer?.path ?? [],
	shown: answer?.view,
});

export type DrillController = ReturnType<typeof useDrill>;
