import type {
	DrillAnswer,
	DrillItem,
	DrillItemsView,
	DrillState,
} from "@derive-to/dashboards-core";
import { useRef, useState } from "react";

/** One read of a drill: its first page, or the page after a cursor. */
type Ask = (state: DrillState, page?: { after: string }) => Promise<DrillAnswer>;

type Pages = { key: string; views: DrillItemsView[]; failed?: Error };

/** The pages of Items read past the first, for one drill and one viewer. */
export function useMorePages(
	key: string,
	state: DrillState | undefined,
	first: DrillItemsView | undefined,
	ask: Ask,
) {
	const [pages, setPages] = useState<Pages>({ key: "", views: [] });
	const [loadingFor, setLoadingFor] = useState<string>();
	// Later pages belong to the first page they continued: a refresh reads a new first page (its
	// cursor is sealed anew), so the pages read after the old one are dropped, not shown with it.
	const chain = `${key}|${first?.next ?? ""}`;
	const current = useRef(chain);
	current.current = chain;
	const mine = pages.key === chain ? pages : { key: chain, views: [] };
	const last = mine.views.at(-1) ?? first;
	const loading = loadingFor === chain;
	const more = async () => {
		if (state === undefined || last?.next === undefined || loading) return;
		// An answer is kept only while its chain is still the one shown.
		const at = chain;
		const own = (p: Pages) => (p.key === at ? p.views : []);
		setLoadingFor(at);
		try {
			const answer = await ask(state, { after: last.next });
			const view = answer.view;
			if (view.by === "items" && current.current === at)
				setPages((p) => ({ key: at, views: [...own(p), view] }));
		} catch (error) {
			if (current.current === at)
				setPages((p) => ({
					key: at,
					views: own(p),
					failed: error instanceof Error ? error : new Error(String(error)),
				}));
		} finally {
			setLoadingFor((l) => (l === at ? undefined : l));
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
