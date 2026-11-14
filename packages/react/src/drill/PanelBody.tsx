import type { DrillItemsView } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { DashboardsError } from "../errors";
import { formatCell } from "../format";
import type { Messages } from "../messages";
import { Bars } from "./Bars";
import { FieldPicker, OnlyToggle, Operands } from "./Controls";
import type { DrillPanelProps } from "./DrillPanel";
import { Items } from "./Items";
import type { DrillController } from "./useDrill";

/** Items' count and sort, then Show more while there are more, with a retry when a page fails. */
function ItemsFoot({ d }: { d: DrillController }) {
	const format = useDashboards();
	const { messages } = format;
	const view = d.items.view;
	if (view === undefined || d.summary === undefined) return null;
	// Under "Only <numerator>", the list is the numerator's rows, so its count is theirs.
	const count = view.numerator?.only === true ? view.numerator.count : d.summary.itemCount;
	const total = count === undefined ? undefined : formatCell(count, { type: "int" }, format);
	const sort = sortText(view, messages);
	return (
		<>
			<p className="dd-records-count" aria-live="polite">
				{messages.drillShowing(d.items.items.length, total)} · {sort}
			</p>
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
			aria-disabled={d.items.loadingMore}
			onClick={() => {
				if (!d.items.loadingMore) void d.items.more();
			}}
		>
			{label}
		</button>
	);
}

/** What the view shows: bars or columns, items, or a formula's parts. */
function Body({ d, props }: { d: DrillController; props: DrillPanelProps }) {
	const shown = d.shown;
	if (shown === undefined) return null;
	if (shown.by === "items") return <ItemsBody d={d} view={shown} props={props} />;
	if (shown.by === "explanation") return <Operands d={d} />;
	return (
		<Bars
			view={shown}
			{...(d.state?.entry === undefined ? {} : { entry: d.state.entry })}
			onOpen={d.open}
		/>
	);
}

/** Items: the Only filter, a percentile's marker row, then the rows. */
function ItemsBody(a: { d: DrillController; view: DrillItemsView; props: DrillPanelProps }) {
	const format = useDashboards();
	const { d, view, props } = a;
	const p = view.percentile;
	return (
		<>
			<OnlyToggle d={d} />
			{p === undefined || d.summary === undefined ? null : (
				<p className="dd-drill-marker">
					{format.messages.drillPercentile(
						p,
						formatCell(d.summary.value, d.summary.column, format),
					)}
				</p>
			)}
			<Items
				view={view}
				items={d.items.items}
				options={props}
				noun={d.summary?.noun?.one}
				timeZone={d.summary?.receipt.calendar.timezone}
				Empty={props.components?.Empty}
			/>
		</>
	);
}

/** A failed read in words a person can act on: out of date (close it), or could not load (try again). */
function Failed({ d, close }: { d: DrillController; close: () => void }) {
	const { messages } = useDashboards();
	const code = d.error instanceof DashboardsError ? d.error.code : undefined;
	const stale = code === "SELECTION_INVALID" || code === "DRILL_STALE";
	return (
		<p className="dd-tile-error" role="alert">
			{stale ? messages.drillStale : messages.drillFailed}{" "}
			<button type="button" className="dd-button dd-quiet" onClick={stale ? close : d.retry}>
				{stale ? messages.drillStaleClose : messages.drillRetry}
			</button>
		</p>
	);
}

/** A failed read, or the panel loading, or its body. */
export function Main({
	d,
	props,
	close,
}: {
	d: DrillController;
	props: DrillPanelProps;
	close: () => void;
}) {
	if (d.status === "error") return <Failed d={d} close={close} />;
	const Loading = props.components?.Loading;
	if (d.status === "loading")
		return Loading === undefined ? (
			<ul className="dd-drill-skeleton" aria-busy="true">
				{[0, 1, 2, 3].map((i) => (
					<li key={i} />
				))}
			</ul>
		) : (
			<Loading />
		);
	return (
		<>
			<FieldPicker d={d} />
			<div className="dd-drill-body" aria-busy={d.updating} data-updating={d.updating || undefined}>
				<Body d={d} props={props} />
				<ItemsFoot d={d} />
			</div>
		</>
	);
}

/** On a phone, before the full page: a button with how many rows there are. */
export function SeeRows({ d, onExpand }: { d: DrillController; onExpand: () => void }) {
	const format = useDashboards();
	const count = d.summary?.itemCount;
	return (
		<button type="button" className="dd-button dd-drill-see" onClick={onExpand}>
			{format.messages.drillSee(
				count === undefined ? "" : formatCell(count, { type: "int" }, format),
			)}
		</button>
	);
}
