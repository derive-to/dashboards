import type { Picks, Tab, TileResult } from "@derive-dashboards/core";
import { useRef } from "react";
import useSWRSubscription from "swr/subscription";
import { useDashboards } from "./context";

type TileAnswers = { results: ReadonlyMap<string, TileResult>; done: boolean };

/**
 * The answers for one tab's tiles under the current picks, filled in as each tile finishes.
 * While new answers load, a tile keeps its last complete answer.
 */
export function useTiles(
	id: string,
	tab: Tab | undefined,
	picks: Picks,
	draft: number | undefined,
) {
	const { client } = useDashboards();
	const widgetIds = tab?.layout.map((item) => item.widget) ?? [];
	const key = widgetIds.length === 0 ? null : ["dd-tiles", id, tab?.id, widgetIds, picks, draft];
	const live = useSWRSubscription<TileAnswers, Error, typeof key>(key, (_key, { next }) => {
		const controller = new AbortController();
		const results = new Map<string, TileResult>();
		const request = {
			dashboardId: id,
			tiles: widgetIds.map((widgetId) => ({ widgetId })),
			picks,
			...(draft === undefined ? {} : { draft: true as const }),
		};
		const read = async () => {
			try {
				for await (const line of client.tiles(request, controller.signal)) {
					if ("done" in line) {
						next(null, { results, done: true });
						continue;
					}
					const widgetId = widgetIds[line.i] ?? "";
					results.set(widgetId, line.ok ? line.result : { widgetId, error: line.error });
					next(null, { results: new Map(results), done: false });
				}
			} catch (error) {
				if (!controller.signal.aborted)
					next(error instanceof Error ? error : new Error(String(error)));
			}
		};
		void read();
		// SWR calls the returned function to unsubscribe, though its types say the callback returns void.
		// oxlint-disable-next-line typescript/strict-void-return
		return () => {
			controller.abort();
		};
	});
	const settled = useRef<ReadonlyMap<string, TileResult>>(new Map());
	if (live.data?.done === true) settled.current = live.data.results;
	const current = live.data?.results ?? new Map<string, TileResult>();
	const results = new Map([...settled.current, ...current]);
	const pending = new Set(widgetIds.filter((w) => !current.has(w)));
	return { results, pending: live.error === undefined ? pending : new Set<string>() };
}
