import type {
	DrillAnswer,
	DrillItem,
	DrillItemsView,
	DrillState,
	DrillView,
} from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useDashboards } from "../context";
import { type DrillChange, type DrillHistory, deeper, drillKey, onEntry, upTo } from "./state";

/** The pages of Items read past the first, for one drill. */
function useMorePages(state: DrillState | undefined, first: DrillItemsView | undefined) {
	const { client } = useDashboards();
	const [pages, setPages] = useState<{ key: string; views: DrillItemsView[] }>({
		key: "",
		views: [],
	});
	const [loading, setLoading] = useState(false);
	const key = state === undefined ? "" : drillKey(state);
	const views = pages.key === key ? pages.views : [];
	const last = views.at(-1) ?? first;
	const more = async () => {
		if (state === undefined || last?.next === undefined || loading) return;
		setLoading(true);
		try {
			const answer = await client.drill({ state, page: { after: last.next } });
			if (answer.view.by === "items") setPages({ key, views: [...views, answer.view] });
		} finally {
			setLoading(false);
		}
	};
	const items: DrillItem[] = [first, ...views].flatMap((v) => v?.items ?? []);
	return { items, more, hasMore: last?.next !== undefined, loadingMore: loading };
}

/**
 * When the server normalizes a state (picks the first view, drops a step that fixed a field
 * twice), the host is told, and the answer it already has serves the new state too.
 */
function useNormalized(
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
		void mutate(["dd-drill", normal], answer, { revalidate: false });
		latest.current(answer.state, "replace");
	}, [state, answer, mutate]);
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
	if (asked.error !== undefined) return "error";
	return asked.data === undefined ? "loading" : "ready";
}

/**
 * The drill controller every drill UI sits on, `<DrillPanel>` included: the drill's answer for
 * its state, and the moves a person makes (another view, a step deeper, Back, a breadcrumb,
 * close), each told to the host as the next state with whether Back should undo it. Headless:
 * no markup or styles. The state is the host's (in its URL, say); the controller never writes
 * history itself.
 */
export function useDrill({ state, onStateChange }: DrillOptions) {
	const { client } = useDashboards();
	const asked = useSWR(state === undefined ? null : ["dd-drill", drillKey(state)], () =>
		state === undefined ? Promise.reject(new Error("No drill.")) : client.drill({ state }),
	);
	const answer = asked.data;
	useNormalized(state, answer, onStateChange);
	const shown = answer?.view;
	const itemsView = shown?.by === "items" ? shown : undefined;
	const pages = useMorePages(state, itemsView);
	return {
		state,
		answer,
		summary: answer?.summary,
		path: answer?.path ?? [],
		view: state?.view,
		shown,
		items: { ...pages, view: itemsView },
		status: statusOf(asked),
		error: asked.error instanceof Error ? asked.error : undefined,
		retry: () => void asked.mutate(),
		...movesOf(state, onStateChange),
	};
}

export type DrillController = ReturnType<typeof useDrill>;
