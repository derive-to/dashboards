import { type DateRange, encodeExplore, type Left, type Widget } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import { type BuilderState, emptyBuilder, widgetOf } from "../builder/base";
import { WidgetBuilder } from "../builder/WidgetBuilder";
import { useDashboards } from "../context";
import type { Messages } from "../messages";
import { AddPanel } from "./AddPanel";
import { CopyLink } from "./CopyLink";
import { type OpenDashboard, useAdd } from "./useAdd";
import { type ExploreFrom, type Saving, useSaveToTile } from "./useSaveToTile";

/** The tile a chart was explored from, and what `exploreFrom` could not carry from it. */
export type ExploredFrom = ExploreFrom & { left?: readonly Left[] };

export type ExploreProps = {
	/** The builder's state, when the host keeps it whole. Left out, Explore holds it. */
	state?: BuilderState;
	/**
	 * The chart to open, where the host keeps only the chart (a link's, `decodeExplore`) and not
	 * the state: read when it is another chart than the one Explore last gave `onStateChange`.
	 */
	chart?: Widget;
	/**
	 * The next state on every change, and the chart it makes (none while it is not yet a chart):
	 * the host keeps either, and the address with it (`encodeExplore(chart)`).
	 */
	onStateChange?: (next: BuilderState, chart: Widget | undefined) => void;
	/** The tile it was opened from (`<Dashboard onExplore>` hands it over): Save to tile writes back to it. */
	from?: ExploredFrom;
	/**
	 * Opens a dashboard in edit mode with a tile in view: where Add to dashboard and Save to tile
	 * go once they have written. Without it neither is offered.
	 */
	onOpenDashboard?: OpenDashboard;
	/** The link Copy link copies, given the chart as text (`encodeExplore`); this page's address with it as the fragment by default. */
	link?: (encoded: string) => string;
};

/** This page's address with the chart as its fragment. */
const hereWith = (encoded: string) =>
	`${globalThis.location.origin}${globalThis.location.pathname}${globalThis.location.search}#${encoded}`;

/** The names of what did not come from the dashboard, as a person knows each. */
const leftNames = (left: readonly Left[], messages: Messages) =>
	left.map((l) =>
		l.kind === "pick" ? messages.notCarriedPick(l.label) : messages.notCarriedLock(l.label),
	);

/** The key a tile is remembered by: a chart opened from another tile starts afresh. */
const fromKey = (from: ExploreFrom | undefined) =>
	from === undefined ? "" : `${from.dashboardId}\u0000${from.widgetId}`;

/** A chart as text, to tell one from another: none for no chart. */
const textOf = (chart: Widget | undefined) => (chart === undefined ? "" : encodeExplore(chart));

/**
 * The state shown: the host's where it keeps one, else Explore's own, opened on the host's
 * chart, and again when the host gives another (not the one Explore just gave it back); and
 * how a change goes, to the host and to Explore's own.
 */
function useHeld({ state, chart, onStateChange }: ExploreProps) {
	const text = textOf(chart);
	const [own, setOwn] = useState(() => ({ state: emptyBuilder(chart), seen: text, gave: text }));
	if (text !== own.seen)
		setOwn({
			state: chart === undefined || text === own.gave ? own.state : emptyBuilder(chart),
			seen: text,
			gave: own.gave,
		});
	const shown = state ?? own.state;
	const change = (next: BuilderState) => {
		const made = widgetOf(next);
		setOwn({ state: next, seen: own.seen, gave: textOf(made) });
		onStateChange?.(next, made);
	};
	return { shown, change };
}

/**
 * Where the chart came from, as long as it stays the chart opened from that tile: the range it
 * came with (a range left as it came is not written back over the tile), and whether Start over
 * has let it go.
 */
function useArrival(from: ExploredFrom | undefined, range: DateRange | undefined) {
	const key = fromKey(from);
	const [arrival, setArrival] = useState({ key, range, gone: false });
	if (arrival.key !== key) setArrival({ key, range, gone: false });
	const held = arrival.key === key && !arrival.gone;
	return {
		from: held ? from : undefined,
		range: arrival.key === key ? arrival.range : range,
		letGo: () => {
			setArrival({ key, range: undefined, gone: true });
		},
	};
}

/** Where a write goes when the host opens no dashboards: nowhere, as Add and Save are not drawn. */
const NOWHERE = (): void => {
	// Intentionally empty: without `onOpenDashboard` neither action is offered.
};

/** Save to tile, with what refused it under it. */
function SaveToTile({ saving, widget }: { saving: Saving; widget: Widget | undefined }) {
	const { messages } = useDashboards();
	return (
		<span className="dd-explore-save">
			<button
				type="button"
				className="dd-button dd-primary"
				aria-disabled={widget === undefined || saving.busy}
				onClick={() => {
					if (widget !== undefined) void saving.save(widget);
				}}
			>
				{saving.busy ? messages.exploreSaving : messages.exploreSaveToTile}
			</button>
			{saving.error === undefined ? null : (
				<span className="dd-explore-refused" role="alert">
					{saving.error}
				</span>
			)}
		</span>
	);
}

/** Add to dashboard and the panel it opens. */
function AddToDashboard({ widget, onOpen }: { widget: Widget | undefined; onOpen: OpenDashboard }) {
	const { messages } = useDashboards();
	const adding = useAdd(widget, onOpen);
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button
				ref={button}
				type="button"
				className="dd-button"
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-disabled={widget === undefined}
				onClick={() => {
					if (widget !== undefined) setOpen((was) => !was);
				}}
			>
				{messages.exploreAdd}
			</button>
			<AddPanel
				anchor={button}
				open={open && widget !== undefined}
				onClose={() => {
					setOpen(false);
				}}
				adding={adding}
				title={widget?.title ?? ""}
			/>
		</>
	);
}

/** The header's actions: Save to tile where offered, Add to dashboard where the host opens dashboards, Copy link, Start over. */
function Actions(props: {
	widget: Widget | undefined;
	saving: Saving;
	onOpenDashboard: OpenDashboard | undefined;
	link: (encoded: string) => string;
	onStartOver: () => void;
}) {
	const { messages } = useDashboards();
	const { widget, onOpenDashboard } = props;
	return (
		<span className="dd-explore-actions">
			{props.saving.offered ? <SaveToTile saving={props.saving} widget={widget} /> : null}
			{onOpenDashboard === undefined ? null : (
				<AddToDashboard widget={widget} onOpen={onOpenDashboard} />
			)}
			<CopyLink widget={widget} link={props.link} />
			<button type="button" className="dd-button dd-quiet" onClick={props.onStartOver}>
				{messages.exploreStartOver}
			</button>
		</span>
	);
}

/** "Not carried over: …" over the preview, where something did not come from the tile. */
function LeftLine({ left }: { left: readonly Left[] }) {
	const { messages } = useDashboards();
	return <p className="dd-explore-left">{messages.notCarried(leftNames(left, messages))}</p>;
}

/**
 * Explore: the widget builder as a page of its own, to ask a new question and keep what was
 * worth keeping. Its header has the chart's title and its actions: Add to dashboard, Copy link,
 * Start over, and Save to tile for a chart explored from a tile of a dashboard the viewer may
 * edit. It never touches the address: the host keeps the state (`onStateChange`), as it keeps a
 * dashboard's view.
 */
export function Explore(props: ExploreProps) {
	const { from, onOpenDashboard, link } = props;
	const { messages } = useDashboards();
	const held = useHeld(props);
	const arrival = useArrival(from, held.shown.query?.time?.range);
	const widget = widgetOf(held.shown);
	const saving = useSaveToTile(arrival.from, arrival.range, onOpenDashboard ?? NOWHERE);
	const left = arrival.from?.left ?? [];
	return (
		<section className="dd-explore" aria-label={messages.explorePage}>
			<WidgetBuilder
				state={held.shown}
				onStateChange={held.change}
				actions={
					<Actions
						widget={widget}
						saving={{ ...saving, offered: saving.offered && onOpenDashboard !== undefined }}
						onOpenDashboard={onOpenDashboard}
						link={link ?? hereWith}
						onStartOver={() => {
							arrival.letGo();
							held.change(emptyBuilder());
						}}
					/>
				}
				{...(left.length === 0 ? {} : { note: <LeftLine left={left} /> })}
			/>
		</section>
	);
}
