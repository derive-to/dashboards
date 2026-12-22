import type { DrillAnswer, DrillItemsView, DrillState } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import type { DashboardsClient } from "../client";

export type PageRead = { after: string; stop: AbortController };

type Ask = (state: DrillState, page: PageRead) => Promise<DrillAnswer>;

type Pages = { key: string; views: DrillItemsView[]; failed?: Error };

const cursorKey = (chain: string, next: string | undefined) => JSON.stringify([chain, next]);

function visiblePages(pages: Pages | undefined, first: DrillItemsView | undefined, chain: string) {
	const held = pages?.key === chain ? pages : undefined;
	const views = [first, ...(held?.views ?? [])];
	return {
		items: views.flatMap((v) => v?.items ?? []),
		// Any page may be the one that says the list was cut: the last one often is.
		truncated: views.some((v) => v?.truncated === true),
		next: (held?.views.at(-1) ?? first)?.next,
		failed: held?.failed,
	};
}

/**
 * Every page of a drill's Items from the first, one read at a time, for a file of the whole
 * list: the same search, order and Only as `state`. The pages on screen are left as they are.
 */
export async function* everyPage(
	client: DashboardsClient,
	state: DrillState,
	{ signal, limit }: { signal?: AbortSignal; limit?: number } = {},
): AsyncGenerator<DrillItemsView> {
	const size = limit === undefined ? {} : { limit };
	let page: { after?: string; limit?: number } = size;
	for (;;) {
		// oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
		const { view } = await client.drill({ state, page, summary: false }, signal);
		if (view.by !== "items") return;
		yield view;
		if (view.next === undefined) return;
		page = { ...size, after: view.next };
	}
}

const pageError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

/** The pages of Items read past the first, for one drill and one viewer. */
export function useMorePages(
	key: string,
	state: DrillState | undefined,
	first: DrillItemsView | undefined,
	ask: Ask,
) {
	const [pages, setPages] = useState<Pages>();
	const [loadingFor, setLoadingFor] = useState<string>();
	const pending = useRef<{ chain: string; stop: AbortController } | undefined>(undefined);
	// Later pages belong to the first page they continued: a refresh reads a new first page (its
	// cursor is sealed anew), so the pages read after the old one are dropped, not shown with it.
	const chain = `${key}|${first?.next ?? ""}`;
	const { items, next, failed, truncated } = visiblePages(pages, first, chain);
	const cursor = cursorKey(chain, next);
	const current = useRef<string | undefined>(cursor);
	current.current = cursor;
	const loading = loadingFor === chain;
	const isCurrent = () => current.current === cursor;
	const canStart = () => isCurrent() && pending.current?.chain !== chain;
	const more = async () => {
		if (state === undefined || next === undefined || !canStart()) return;

		const request = { chain, stop: new AbortController() };
		const mayCommit = () => isCurrent() && !request.stop.signal.aborted;
		const own = (p: Pages | undefined) => (p?.key === chain ? p.views : []);
		pending.current = request;
		setLoadingFor(chain);
		try {
			const { view } = await ask(state, { after: next, stop: request.stop });
			if (view.by === "items" && mayCommit()) {
				// Retire this cursor before more() settles, even if React has not rendered yet.
				current.current = undefined;
				setPages((p) => ({ key: chain, views: [...own(p), view] }));
			}
		} catch (error) {
			if (mayCommit())
				setPages((p) => ({
					key: chain,
					views: own(p),
					failed: pageError(error),
				}));
		} finally {
			if (pending.current === request) {
				pending.current = undefined;
				setLoadingFor(undefined);
			}
		}
	};
	return {
		items,
		truncated,
		more,
		hasMore: next !== undefined,
		loadingMore: loading,
		...(failed === undefined ? {} : { moreError: failed }),
	};
}
