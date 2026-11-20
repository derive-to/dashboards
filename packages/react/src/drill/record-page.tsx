import type { DrillItem } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { RECORD_PAGES } from "./words";

const SIZE = 100;

/** Keep both record layouts on the same page. Appending a batch reveals its first new row. */
export function useRecordPage(items: readonly DrillItem[]) {
	const first = items[0];
	const loaded = items.length;
	const [page, setPage] = useState({ first, loaded, start: 0 });
	if (first !== page.first || loaded !== page.loaded) {
		const appended = first === page.first && loaded > page.loaded;
		const start = appended ? Math.floor(page.loaded / SIZE) * SIZE : 0;
		setPage({ first, loaded, start });
	}
	const start = page.start;
	return {
		start,
		end: Math.min(start + SIZE, loaded),
		paged: loaded > SIZE,
		items: items.slice(start, start + SIZE),
		previous: () => {
			setPage({ first, loaded, start: start - SIZE });
		},
		next: () => {
			setPage({ first, loaded, start: start + SIZE });
		},
	};
}

export function RecordPager({
	page,
	loaded,
}: {
	page: ReturnType<typeof useRecordPage>;
	loaded: number;
}) {
	const { messages } = useDashboards();
	const words = messages.drillRecordPages ?? RECORD_PAGES;
	return (
		<div className="dd-record-pager">
			<button
				type="button"
				aria-disabled={page.start === 0}
				onClick={page.start === 0 ? undefined : page.previous}
			>
				{words.previous}
			</button>
			<button
				type="button"
				aria-disabled={page.end === loaded}
				onClick={page.end === loaded ? undefined : page.next}
			>
				{words.next}
			</button>
		</div>
	);
}
