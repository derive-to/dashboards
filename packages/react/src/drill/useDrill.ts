import type {
	DrillAnswer,
	DrillItemsView,
	DrillState,
	DrillSummary,
	DrillView,
	Grain,
} from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { DashboardsClient } from "../client";
import { useDashboards } from "../context";
import { everyPage, type PageRead, useMorePages } from "./pages";
import {
	type DrillChange,
	type DrillHistory,
	deeper,
	drillKey,
	itemFields,
	onEntry,
	pathKey,
	readState,
	showsFields,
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
	const begin = (page: PageRead | undefined) => {
		const stop = page?.stop ?? new AbortController();
		paging.current?.abort();
		if (page === undefined) {
			running.current?.abort();
			running.current = stop;
		} else paging.current = stop;
		return stop;
	};
	return async (state: DrillState, page?: PageRead): Promise<DrillAnswer> => {
		const stop = begin(page);
		const have = known.get(`${scope}|${pathKey(state)}`);
		const skip = have !== undefined && (page !== undefined || !needsSummary(state.view));
		const answer = await client.drill(
			{
				state,
				...(page === undefined ? {} : { page: { after: page.after } }),
				...(skip ? { summary: false } : {}),
			},
			stop.signal,
		);
		if (!stop.signal.aborted && answer.summary !== undefined)
			known.set(`${scope}|${pathKey(answer.state)}`, answer.summary);
		return answer.summary === undefined && have !== undefined
			? { ...answer, summary: have }
			: answer;
	};
}

/**
 * When the server normalizes a state (seals a clicked row, picks the first view, drops a step
 * that fixed a field twice), the host is told, and the answer it already has serves the new
 * state too.
 */
function useAnswer({
	scope,
	state,
	ask,
	onChange,
	glanced,
}: {
	state: DrillState | undefined;
	scope: string;
	ask: ReturnType<typeof useAsk>;
	onChange: DrillChange;
	/** The keys a glance has read: a view opened on one shows that answer and asks for no other. */
	glanced: ReadonlySet<string>;
}) {
	const { mutate } = useSWRConfig();
	const read = readState(state);
	const key = read === undefined ? null : (["dd-drill", scope, drillKey(read)] as const);
	const seeded = useRef<{ scope: string; key: string } | undefined>(undefined);
	const justAnswered = seeded.current?.scope === scope && seeded.current.key === key?.[2];
	const held = justAnswered || (key !== null && glanced.has(`${scope}|${key[2]}`));
	const asked = useSWR(
		key,
		() => (read === undefined ? Promise.reject(new Error("No drill.")) : ask(read)),
		held ? { revalidateIfStale: false } : {},
	);
	const latest = useRef(onChange);
	latest.current = onChange;
	const answer = asked.data;
	useEffect(() => {
		seeded.current = undefined;
		if (state === undefined || answer === undefined) return;
		const normal = drillKey(answer.state);
		if (normal === drillKey(itemFields(state, false))) return;
		seeded.current = { scope, key: normal };
		void mutate(["dd-drill", scope, normal], answer, { revalidate: false });
		latest.current(itemFields(answer.state, showsFields(state)), "replace");
	}, [scope, state, answer, mutate]);
	return { asked, read, key };
}

export type DrillOptions = {
	state: DrillState | undefined;
	onStateChange: DrillChange;
	/**
	 * Read the step over time beside whatever view is shown (`glance`): a small chart for the
	 * header, and Over time then opens at once, from the same answer. One more read a step, so
	 * it is for a surface with room to show it.
	 */
	trendGlance?: boolean | undefined;
};

/** Over time at a grain, or at the step's first where none is picked. */
const overTime = (grain: Grain | undefined): DrillView =>
	grain === undefined ? { by: "trend" } : { by: "trend", grain };

/**
 * What the glance reads: the step over time, once its summary says it has one, whichever of
 * the step's views is shown (a comparison is of two periods, not of a step).
 */
function glanceOf(
	state: DrillState | undefined,
	summary: DrillSummary | undefined,
	at: { on: boolean; grain: Grain | undefined },
) {
	if (!at.on || state === undefined || summary?.can.trend.ok !== true) return;
	return state.view.by === "comparison" ? undefined : { ...state, view: overTime(at.grain) };
}

/**
 * The grain a reader picked for the glance, kept for the step it was picked on: the next step
 * opens at its own first grain.
 */
function useGlanceGrain(state: DrillState | undefined) {
	const [picked, setPicked] = useState<{ step: string; grain: Grain }>();
	const step = state === undefined ? undefined : pathKey(state);
	return {
		grain: picked !== undefined && picked.step === step ? picked.grain : undefined,
		setGrain: (grain: Grain) => {
			if (step !== undefined) setPicked({ step, grain });
		},
	};
}

/** One read at a time: a new one stops the one before, and so does the end of what reads. */
function useOneAtATime() {
	const running = useRef<AbortController | undefined>(undefined);
	useEffect(
		() => () => {
			running.current?.abort();
		},
		[],
	);
	return () => {
		running.current?.abort();
		const stop = new AbortController();
		running.current = stop;
		return stop.signal;
	};
}

/** The glance an answer holds, and whether one is still on its way. */
function glanceIn(asked: { data?: DrillAnswer | undefined; error?: unknown }, reads: boolean) {
	const view = reads ? asked.data?.view : undefined;
	return {
		view: view?.by === "trend" ? view : undefined,
		loading: reads && asked.data === undefined && asked.error === undefined,
	};
}

type Glance = ReturnType<typeof glanceIn>;

/**
 * The glance to show: the one read, or while the same step is read at another grain, the last
 * one, so the picture stays where it is until the next is here. Another step's is never held.
 */
function useSteadyGlance(read: DrillState | undefined, now: Glance): Glance {
	const last = useRef<{ step: string; view: NonNullable<Glance["view"]> } | undefined>(undefined);
	const step = read === undefined ? undefined : pathKey(read);
	if (now.view !== undefined && step !== undefined) last.current = { step, view: now.view };
	const held = now.loading && last.current?.step === step ? last.current?.view : undefined;
	return held === undefined ? now : { view: held, loading: false };
}

/**
 * The step over time, read once its summary says it has one: of the step as its answer writes
 * it (sealed), so a click the server seals is read once, not as clicked and again as sealed.
 * It is kept under the key Over time itself is read by, with the step's summary, and that key
 * is noted (`glanced`), so opening that view shows this answer and asks for nothing; while
 * that view is shown at its first grain the two are one read. A step the reader moved on from
 * stops being read.
 */
function useGlance(a: {
	client: DashboardsClient;
	scope: string;
	state: DrillState | undefined;
	summary: DrillSummary | undefined;
	on: boolean;
	grain: Grain | undefined;
	glanced: Set<string>;
}) {
	const { client, summary, glanced } = a;
	const read = glanceOf(a.state, summary, a);
	const next = useOneAtATime();
	const asked = useSWR(
		read === undefined ? null : (["dd-drill", a.scope, drillKey(read)] as const),
		async (): Promise<DrillAnswer> => {
			if (read === undefined) throw new Error("No drill.");
			const answer = await client.drill({ state: read, summary: false }, next());
			glanced.add(`${a.scope}|${drillKey(read)}`);
			return summary === undefined ? answer : { ...answer, summary };
		},
		{ revalidateOnFocus: false, revalidateIfStale: false, shouldRetryOnError: false },
	);
	const steady = useSteadyGlance(read, glanceIn(asked, read !== undefined));
	return {
		...steady,
		/** Read it again, as Refresh reads the step again. */
		refresh: () => {
			if (read !== undefined) void asked.mutate();
		},
	};
}

/** The moves a person makes in a drill, each told to the host as the next state. */
function movesOf(state: DrillState | undefined, move: DrillChange) {
	const at = (next: (s: DrillState) => DrillState, history: DrillHistory) => {
		if (state !== undefined) move(next(state), history);
	};
	return {
		setView: (view: DrillView, history: DrillHistory = "replace") => {
			at((s) => ({ ...s, view }), history);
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
			if (showsFields(state)) at((s) => itemFields(s, false), "push");
			else if (steps > 1) at((s) => upTo(s, steps - 1), "push");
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
/** How the read stands: ready while a new view of the same step loads over the last, and what failed, if it did. */
const outcomeOf = (asked: { data?: unknown; error?: unknown }, updating: boolean) => ({
	// A new view that failed says so: the last view is not left standing under its tab.
	status: updating && asked.error === undefined ? ("ready" as const) : statusOf(asked),
	error: asked.error instanceof Error ? asked.error : undefined,
});

/** The summaries read so far, by step: what a step held, asked for by how deep it is, and forgotten for a refresh. */
function summariesOf(
	known: Map<string, DrillSummary>,
	scope: string,
	state: DrillState | undefined,
) {
	const keyOf = (at: DrillState) => `${scope}|${pathKey(at)}`;
	return {
		at: (steps: number) => (state === undefined ? undefined : known.get(keyOf(upTo(state, steps)))),
		forget: () => {
			if (state !== undefined) known.delete(keyOf(state));
		},
	};
}

/**
 * The drill as it may be read under the host's context now. A step opened under another context
 * is stale: its sealed answers and path were drawn under that one, and the server would refuse
 * them. It is never read under the new one: it reads as closed at once, and the drill is asked
 * to close. A step opened after the change (another click, a tile's new answer) is drawn under it.
 */
function useLiveUnderContext(
	contextKey: string,
	state: DrillState | undefined,
	onStateChange: DrillChange,
): DrillState | undefined {
	const step = state === undefined ? undefined : stepOf(state);
	const drawn = useRef({ contextKey, step });
	if (drawn.current.step !== step) drawn.current = { contextKey, step };
	const stale = state !== undefined && drawn.current.contextKey !== contextKey;
	const latest = useRef(onStateChange);
	latest.current = onStateChange;
	useEffect(() => {
		if (stale) latest.current(undefined, "replace");
	}, [stale]);
	return stale ? undefined : state;
}

/** The Items of the drill as shown: the pages read so far, and every page for a file. */
function useItems(a: {
	client: DashboardsClient;
	chain: string;
	state: DrillState | undefined;
	/** The rows shown are still another search's or order's: no page follows them. */
	updating: boolean;
	shown: DrillAnswer["view"] | undefined;
	ask: ReturnType<typeof useAsk>;
}) {
	const { client, chain, ask } = a;
	const read = a.updating ? undefined : a.state;
	const view: DrillItemsView | undefined = a.shown?.by === "items" ? a.shown : undefined;
	const pages = useMorePages(chain, read, view, ask);
	return {
		...pages,
		view,
		/** Every page of the list as it stands, read from the first (`everyPage`). */
		readAll: (options?: { signal?: AbortSignal; limit?: number }) => {
			if (read === undefined) throw new Error("The list is still being read.");
			return everyPage(client, read, options);
		},
	};
}

export function useDrill({ state: given, onStateChange, trendGlance }: DrillOptions) {
	const { client, cacheScope: viewerScope, contextKey } = useDashboards();
	// A drill's answers, pages and glances are kept per host context: one under another view is another drill.
	const cacheScope = `${viewerScope}|${contextKey}`;
	const state = useLiveUnderContext(contextKey, given, onStateChange);
	const known = useRef(new Map<string, DrillSummary>());
	const summaries = summariesOf(known.current, cacheScope, state);
	const ask = useAsk(client, cacheScope, known.current);
	const glanced = useRef(new Set<string>());
	const { asked, read, key } = useAnswer({
		scope: cacheScope,
		state,
		ask,
		onChange: onStateChange,
		glanced: glanced.current,
	});
	const { answer, updating } = useSteady(state, asked.data);
	const items = useItems({
		client,
		chain: `${cacheScope}|${key?.[2] ?? ""}`,
		state: read,
		updating,
		shown: answer?.view,
		ask,
	});
	const picked = useGlanceGrain(answer?.state);
	const glance = useGlance({
		client,
		scope: cacheScope,
		// The step as its answer writes it: the click's own writing is about to be replaced.
		state: answer?.state,
		summary: answer?.summary,
		on: trendGlance === true,
		grain: picked.grain,
		glanced: glanced.current,
	});
	return {
		state,
		answer,
		/** The step over time, where `trendGlance` asked for it and the step has one. */
		glance: glance.view,
		/** That glance is on its way: a surface can hold its place, so nothing moves when it comes. */
		glanceLoading: glance.loading,
		/** Reads the glance at another grain, for this step: the view shown stays as it is. */
		setGlanceGrain: picked.setGrain,
		...answered(answer),
		view: state?.view,
		items,
		/**
		 * The summary of the step `steps` deep, where it is known: the reader came through it, or
		 * it is this one. A link opened deeper knows only its own.
		 */
		summaryAt: summaries.at,
		...outcomeOf(asked, updating),
		/** A new view of the same step is loading: the last one stays, its controls with it. */
		updating,
		// Refresh reads everything again: the known summary of this step is dropped first, so new
		// rows never sit beside the count they were read before.
		retry: () => {
			summaries.forget();
			glanced.current.clear();
			void asked.mutate();
			glance.refresh();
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
