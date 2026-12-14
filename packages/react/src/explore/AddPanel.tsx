import type { DashboardListResponse, Widget } from "@derive-to/dashboards-core";
import { type ReactNode, type RefObject, useId, useState } from "react";
import { useDashboards } from "../context";
import { matching } from "../DashboardList";
import { failureWords } from "../failure-words";
import { Popover } from "../filters/popover";
import { Input } from "../primitives";
import { type Adding, type AddTarget, keyOf, type OpenDashboard, useAdd } from "./useAdd";

type Listed = DashboardListResponse["dashboards"][number];

/** What a target says beside itself: Adding…, or why it was refused. */
function Said({ adding, target }: { adding: Adding; target: AddTarget }) {
	const { messages } = useDashboards();
	const key = keyOf(target);
	if (adding.busy === key)
		return (
			<span className="dd-explore-said" role="status">
				{messages.exploreAdding}
			</span>
		);
	const refused = adding.said[key];
	return refused === undefined ? null : (
		<p className="dd-explore-refused" role="alert">
			{refused}
		</p>
	);
}

/**
 * New dashboard, first in the panel where the viewer may make one: a press asks for its title,
 * the chart's to start with; Create and add makes it and adds the chart.
 */
function NewDashboard({ adding, title }: { adding: Adding; title: string }) {
	const { messages } = useDashboards();
	const [naming, setNaming] = useState<string>();
	const field = useId();
	if (naming === undefined)
		return (
			<li>
				<button
					type="button"
					className="dd-explore-row dd-explore-new"
					onClick={() => {
						setNaming(title);
					}}
				>
					{messages.exploreNewDashboard}
				</button>
			</li>
		);
	const create = () => void adding.add({ title: naming.trim() === "" ? title : naming.trim() });
	return (
		<li className="dd-explore-naming">
			<label htmlFor={field}>{messages.exploreNewTitle}</label>
			<Input
				id={field}
				className="dd-control"
				value={naming}
				// The title field opens where the press was, so typing goes straight into it.
				// oxlint-disable-next-line jsx-a11y/no-autofocus -- it opens on the viewer's own press, in place of the button pressed
				autoFocus
				onChange={(event) => {
					setNaming(event.target.value);
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") create();
				}}
			/>
			<button
				type="button"
				className="dd-button dd-primary"
				aria-disabled={adding.busy !== undefined}
				onClick={create}
			>
				{messages.exploreCreate}
			</button>
			<Said adding={adding} target={{ title }} />
		</li>
	);
}

/** One dashboard to add the chart to, and what its press said. */
function Row({ adding, d }: { adding: Adding; d: Listed }) {
	const { messages } = useDashboards();
	return (
		<li>
			<button
				type="button"
				className="dd-explore-row"
				aria-disabled={adding.busy !== undefined}
				onClick={() => void adding.add({ id: d.id })}
			>
				<span className="dd-explore-row-title">{d.title}</span>
				{d.unpublished === true ? (
					<span className="dd-explore-row-note">{messages.unpublished}</span>
				) : null}
			</button>
			<Said adding={adding} target={{ id: d.id }} />
		</li>
	);
}

/** The list as it stands: loading, failed with Try again, nothing matching, or the rows. */
function Rows({ adding, search }: { adding: Adding; search: string }) {
	const { messages } = useDashboards();
	const { list } = adding;
	if (list.data === undefined && list.error !== undefined)
		return (
			<li className="dd-explore-state" role="alert">
				{messages.exploreListFailed} {failureWords(list.error, messages)}{" "}
				<button type="button" className="dd-button dd-quiet" onClick={() => void list.mutate()}>
					{messages.exploreTryAgain}
				</button>
			</li>
		);
	if (list.data === undefined)
		return (
			<li className="dd-explore-state" role="status">
				{messages.exploreLoading}
			</li>
		);
	const shown = matching(list.data.dashboards, search);
	if (shown.length === 0) return <li className="dd-explore-state">{messages.exploreNoMatch}</li>;
	return shown.map((d) => <Row key={d.id} adding={adding} d={d} />);
}

/**
 * Add to dashboard: the dashboards the viewer can open, with a search, and New dashboard first
 * where they may make one. The list does not say who may edit which, so every one is offered,
 * and one that refuses says so beside itself while the panel stays open.
 */
export type AddToDashboardPanelProps = {
	anchor: RefObject<HTMLElement | null>;
	open: boolean;
	onClose: () => void;
	widget: Widget;
	onOpenDashboard: OpenDashboard;
	children?: (busy: boolean) => ReactNode;
};

export function AddToDashboardPanel(props: AddToDashboardPanelProps) {
	const { messages } = useDashboards();
	const [search, setSearch] = useState("");
	const { widget, open, onClose, onOpenDashboard } = props;
	const adding = useAdd(widget, open, (id, at) => {
		onClose();
		onOpenDashboard(id, at);
	});
	return (
		<Popover
			anchor={props.anchor}
			open={open}
			onClose={onClose}
			label={messages.exploreAddTitle}
			className="dd-explore-panel dd-explore-add"
		>
			<p className="dd-explore-panel-title">{messages.exploreAddTitle}</p>
			<Input
				type="search"
				className="dd-control dd-explore-search"
				aria-label={messages.exploreSearch}
				placeholder={messages.exploreSearch}
				value={search}
				onChange={(event) => {
					setSearch(event.target.value);
				}}
			/>
			<ul className="dd-explore-rows">
				{adding.list.data?.can.create === true ? (
					<NewDashboard adding={adding} title={widget.title} />
				) : null}
				<Rows adding={adding} search={search} />
			</ul>
			{widget.display?.keepDateRange === true ? null : (
				<p className="dd-explore-panel-note">{messages.exploreFollowsDates}</p>
			)}
			{props.children?.(adding.busy !== undefined)}
		</Popover>
	);
}
