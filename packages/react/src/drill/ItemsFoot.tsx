import type { DrillItemsView } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { Messages } from "../messages";
import { countText } from "./counts";
import type { DrillController } from "./useDrill";
import { RECORD_PAGES } from "./words";

/**
 * How many items the list holds: under "Only <numerator>" the numerator's rows; a distinct
 * count's list is its distinct values (its value), not the rows behind them; else the rows.
 */
function listCount(view: DrillItemsView, summary: NonNullable<DrillController["summary"]>) {
	if (view.numerator?.only === true) return view.numerator.count;
	return summary.semantics === "distinct" ? summary.value : summary.itemCount;
}

/** The search the rows shown were read with. */
const searchOf = (d: DrillController) => {
	const view = d.answer?.state.view;
	return view?.by === "items" ? view.search : undefined;
};

/** Items' count and sort, then Show more while there are more, with a retry when a page fails. */
export function RecordCount({
	d,
	range,
}: {
	d: DrillController;
	range?: { first: number; last: number } | undefined;
}) {
	const format = useDashboards();
	const { messages } = format;
	const view = d.items.view;
	if (view === undefined || d.summary === undefined) return null;
	// The step's count is of every row, not of the ones a search found.
	const count = searchOf(d) === undefined ? listCount(view, d.summary) : undefined;
	const total = count === undefined ? undefined : countText(count, format);
	const sort = sortText(view, messages);
	const number = (n: number) => formatCell(n, { type: "int" }, format);
	return (
		<p className="dd-records-count" aria-live="polite">
			{range === undefined
				? messages.drillShowing(d.items.items.length, total)
				: (messages.drillRecordPages ?? RECORD_PAGES).range(
						number(range.first),
						number(range.last),
						number(d.items.items.length),
						total,
					)}{" "}
			· {sort}
		</p>
	);
}

export function ItemsFoot({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	if (d.items.view === undefined) return null;
	return (
		<>
			{d.items.moreError === undefined ? null : (
				<p className="dd-tile-error" role="alert">
					{messages.drillFailed}
				</p>
			)}
			{d.items.hasMore ? <More d={d} /> : null}
		</>
	);
}

/** How the Items are sorted, in words: the declared order, or by the value. */
function sortText(view: DrillItemsView, messages: Messages) {
	if (view.sort !== "records" || view.sorted === undefined) return messages.drillSort[view.sort];
	const field = view.columns.find((c) => c.member === view.sorted?.member)?.label ?? "";
	return messages.drillSorted(field, view.sorted.dir, view.sorted.time);
}

/** Show more, or Loading while a page comes, or Try again when the last one failed. */
function More({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const label = d.items.loadingMore
		? messages.loading
		: d.items.moreError === undefined
			? messages.showMore
			: messages.drillRetry;
	return (
		<button
			type="button"
			className="dd-records-more"
			// Not disabled while loading: a disabled button drops focus to the page.
			aria-disabled={d.items.loadingMore || d.updating}
			onClick={() => {
				if (!d.items.loadingMore && !d.updating) void d.items.more();
			}}
		>
			{label}
		</button>
	);
}
