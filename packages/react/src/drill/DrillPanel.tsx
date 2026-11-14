import type { DrillState, DrillView } from "@derive-to/dashboards-core";
import type { ComponentType, ReactNode } from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import { Bars } from "./Bars";
import { FieldPicker, OnlyToggle, Operands } from "./Controls";
import { Crumbs, DrillHead, Value } from "./Header";
import { type ItemOptions, Items } from "./Items";
import type { DrillChange } from "./state";
import { type DrillController, useDrill } from "./useDrill";

export type DrillPanelProps = ItemOptions & {
	state: DrillState | undefined;
	onStateChange: DrillChange;
	/** The panel's title: the tile's. */
	title?: string;
	/** Close; by default, the state goes to undefined. */
	onClose?: () => void;
	/** Buttons of the host's own, under the views. */
	actions?: ReactNode;
	/** Replace the states the panel draws. */
	components?: { Loading?: ComponentType; Empty?: ComponentType };
};

const VIEWS = ["breakdown", "trend", "items", "explanation"] as const;

/** A view by its name, as a tab opens it: Breakdown with no field lets the server pick one. */
const viewOf = (by: (typeof VIEWS)[number]): DrillView => ({ by });

/** The views as tabs; one the drill cannot show is disabled, with its reason on hover. */
function Tabs({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const can = d.summary?.can;
	if (can === undefined) return null;
	return (
		<div className="dd-drill-tabs" role="tablist">
			{VIEWS.filter((v) => v !== "explanation" || can.explanation.ok).map((v) => {
				const ok = can[v];
				return (
					<button
						key={v}
						type="button"
						role="tab"
						aria-selected={d.view?.by === v}
						disabled={!ok.ok}
						title={ok.ok ? undefined : ok.reason}
						onClick={() => {
							d.setView(viewOf(v));
						}}
					>
						{messages.drillViews[v]}
					</button>
				);
			})}
		</div>
	);
}

/** Items' count and sort, then Show more while there are more. */
function ItemsFoot({ d }: { d: DrillController }) {
	const format = useDashboards();
	const view = d.items.view;
	if (view === undefined || d.summary === undefined) return null;
	// Under "Only <numerator>", the list is the numerator's rows, so its count is theirs.
	const count = view.numerator?.only === true ? view.numerator.count : d.summary.itemCount;
	const total = count === undefined ? undefined : formatCell(count, { type: "int" }, format);
	return (
		<>
			<p className="dd-records-count" aria-live="polite">
				{format.messages.drillShowing(d.items.items.length, total)} ·{" "}
				{format.messages.drillSort[view.sort]}
			</p>
			{d.items.hasMore ? (
				<button
					type="button"
					className="dd-records-more"
					disabled={d.items.loadingMore}
					onClick={() => void d.items.more()}
				>
					{d.items.loadingMore ? format.messages.loading : format.messages.showMore}
				</button>
			) : null}
		</>
	);
}

/** What the view shows: bars, items, or a formula's parts. */
function Body({ d, options }: { d: DrillController; options: ItemOptions }) {
	const shown = d.shown;
	if (shown === undefined) return null;
	if (shown.by === "items")
		return (
			<>
				<OnlyToggle d={d} />
				<Items view={shown} items={d.items.items} options={options} noun={d.summary?.noun?.one} />
			</>
		);
	if (shown.by === "explanation") return <Operands d={d} />;
	return (
		<Bars
			view={shown}
			{...(d.state?.entry === undefined ? {} : { entry: d.state.entry })}
			onOpen={d.open}
		/>
	);
}

/** A failed read, or the panel loading, or its body. */
function Main({ d, props }: { d: DrillController; props: DrillPanelProps }) {
	const { messages } = useDashboards();
	if (d.status === "error")
		return (
			<p className="dd-tile-error" role="alert">
				{d.error?.message ?? messages.drillFailed}{" "}
				<button type="button" className="dd-button dd-quiet" onClick={d.retry}>
					{messages.drillRetry}
				</button>
			</p>
		);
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
			<Body d={d} options={props} />
			<ItemsFoot d={d} />
		</>
	);
}

/**
 * The rows behind a mark, beside the dashboard or wherever the host places it: the path as
 * breadcrumbs, the value and the rows behind it, the views (Breakdown, Over time, Items, and
 * Explanation for a formula), each a click deeper. It sits on `useDrill`; its state is the
 * host's, told back through `onStateChange` with whether Back should undo the change.
 */
export function DrillPanel(props: DrillPanelProps) {
	const format = useDashboards();
	const d = useDrill({ state: props.state, onStateChange: props.onStateChange });
	if (props.state === undefined) return null;
	const title = props.title ?? format.messages.drillTitle;
	const close = props.onClose ?? d.close;
	return (
		<aside className="dd-panel dd-drill" aria-label={title}>
			<DrillHead title={title} onBack={d.back} onClose={close} />
			<Crumbs root={title} path={d.path} onGoTo={d.goTo} />
			{d.summary === undefined ? null : <Value summary={d.summary} />}
			<Tabs d={d} />
			<Main d={d} props={props} />
			{props.actions === undefined ? null : <div className="dd-panel-foot">{props.actions}</div>}
		</aside>
	);
}
