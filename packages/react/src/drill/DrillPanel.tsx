import type { DrillCrumb, DrillState } from "@derive-to/dashboards-core";
import {
	type ComponentType,
	type KeyboardEvent,
	type ReactNode,
	useContext,
	useEffect,
	useRef,
} from "react";
import { useDashboards } from "../context";
import { formatHeadline } from "../headline";
import { stepOnArrow } from "./Beside";
import { Tabs } from "./DrillTabs";
import { Glance } from "./Glance";
import { crumbText, DrillHead, pathPeriod, Steps, Title, Value } from "./Header";
import type { ItemOptions } from "./Items";
import { DrillLink, DrillNamed, DrillSiblings, InDrillModal, TileBeside } from "./modal-context";
import { valueColumn } from "./Notes";
import { Main, SeeRows } from "./PanelBody";
import { useFocusReturn, usePanelLandmark, usePeek } from "./panel-focus";
import { type DrillChange, showsFields } from "./state";
import { type DrillController, useDrill } from "./useDrill";

export type PanelOptions = ItemOptions & {
	/** The panel's title: the tile's. */
	title?: string;
	/** Close; by default, the state goes to undefined. */
	onClose?: () => void;
	/** Buttons of the host's own, under the views. */
	actions?: ReactNode;
	/** Replace the states the panel draws. */
	components?: { Loading?: ComponentType; Empty?: ComponentType };
};

/**
 * The panel over a drill state the host keeps (`state`, `onStateChange`), or over a controller it
 * already holds (`controller`, from `useDrill`), which carries the state itself.
 */
export type DrillPanelProps = PanelOptions &
	(
		| { state: DrillState | undefined; onStateChange: DrillChange; controller?: undefined }
		| { controller: DrillController; state?: undefined; onStateChange?: undefined }
	);

/** The panel over its own controller. */
function OwnController(
	props: PanelOptions & { state: DrillState | undefined; onStateChange: DrillChange },
) {
	// In the dashboard's modal there is room beside the value for the step over time.
	const trendGlance = useContext(InDrillModal);
	const d = useDrill({ state: props.state, onStateChange: props.onStateChange, trendGlance });
	return <Panel {...props} d={d} />;
}

/** Escape closes the drill; the dashboard's own Escape would close it again, so it stops here. */
function closeOnEscape(event: KeyboardEvent, close: () => void) {
	if (event.key !== "Escape") return;
	event.preventDefault();
	event.stopPropagation();
	close();
}

/** The step before by name: its value, or the tile's title for its total (a number tile's root). */
function parentText(
	parent: DrillCrumb | undefined,
	title: string,
	named: (c: DrillCrumb) => string,
): string | undefined {
	if (parent === undefined) return undefined;
	return parent.kind === "total" ? title : named(parent);
}

/** The widget a dashboard's drill opened from: its tile is lit, and focus goes back to it. */
const widgetOf = (state: DrillState | undefined) =>
	state?.origin.kind === "dashboard" ? state.origin.widgetId : undefined;

function rootLink(d: DrillController) {
	if (d.path.every((c) => c.kind === "total")) return;
	return () => {
		d.goTo(0);
	};
}

const isComparison = (d: DrillController) => d.view?.by === "comparison";

/**
 * Whether the step shown is the whole tile's own, which the heading names by the tile's title:
 * a drill with no step, or one whose last step is the tile's total (a number tile's value).
 */
function ofWholeTile(d: DrillController) {
	const last = d.path.at(-1);
	if ((d.state?.path.length ?? 0) === 0) return true;
	return last?.kind === "total" && last.previous !== true;
}
const hasParent = (d: DrillController) => showsFields(d.state) || (d.state?.path.length ?? 0) > 1;

/** What a step held, as a step back to it says it: its value as the header wrote it. */
function useCountAt(d: DrillController) {
	const format = useDashboards();
	return (steps: number) => {
		const summary = d.summaryAt(steps);
		return summary === undefined
			? undefined
			: formatHeadline(summary.value, valueColumn(summary), format);
	};
}

/** Opens Over time, from a view that is not it: there the glance is only a picture. */
function overTimeOf(d: DrillController) {
	if (d.view?.by === "trend") return;
	return () => {
		d.setView({ by: "trend" });
	};
}

/**
 * What the drill is of. The steps before it, then its name and its value: while the answer is
 * on its way the name's place is held, so nothing under it jumps when it comes.
 */
function Subject({ d, title }: { d: DrillController; title: string }) {
	const format = useDashboards();
	const countAt = useCountAt(d);
	const zone = d.summary?.receipt.calendar.timezone;
	const parent = d.path.at(-2);
	const waiting = d.status === "loading" && d.path.length === 0;
	// The marks beside this one are the tile's: only while the step shown is that mark itself.
	const beside = useContext(DrillSiblings);
	const siblings = d.state?.path.length === 1 ? beside : undefined;
	return (
		<div className="dd-drill-subject" aria-busy={waiting || undefined}>
			<Steps path={d.path} timeZone={zone} countAt={countAt} onGoTo={d.goTo} />
			<div className="dd-drill-about">
				<div className="dd-drill-what">
					<Title
						crumb={d.path.at(-1)}
						title={title}
						timeZone={zone}
						step={JSON.stringify(d.state?.path)}
						waiting={waiting}
						siblings={siblings}
					/>
					{d.summary === undefined ? null : (
						<Value
							summary={d.summary}
							period={pathPeriod(d.path)}
							parent={parentText(parent, title, (c) => crumbText(c, format, zone))}
							onRefresh={d.retry}
						/>
					)}
				</div>
				<Glance
					view={d.glance}
					loading={d.glanceLoading}
					entry={d.state?.entry}
					onOpen={overTimeOf(d)}
				/>
			</div>
		</div>
	);
}

function PanelHead({
	d,
	title,
	close,
	wide,
}: {
	d: DrillController;
	title: string;
	close: () => void;
	wide: boolean;
}) {
	// Where the tile is drawn beside the panel, title and all, the head leaves the title to it;
	// where the panel takes the modal's whole width, or no tile is beside it (a phone, a tile on
	// another tab, a panel a host placed), its head says which tile it is of.
	const beside = useContext(TileBeside) && !wide;
	const share = useContext(DrillLink);
	const comparison = isComparison(d);
	// The whole tile's own step is named by the tile's title, large, right under the head: said
	// there too it was read twice (a phone's sheet, a number tile's drill).
	const named = !comparison && ofWholeTile(d);
	return (
		<>
			<DrillHead
				title={beside || named ? undefined : title}
				onRoot={comparison ? undefined : rootLink(d)}
				onBack={hasParent(d) ? d.back : undefined}
				share={share}
				onClose={close}
			/>
			{comparison ? null : <Subject d={d} title={title} />}
		</>
	);
}

const explicitRecords = (d: DrillController) => d.state?.view?.by === "items";

/**
 * Tells the dashboard what the drill's first step is, once its answer names it: the tile of a
 * drill no click opened (a link) finds its mark by it.
 */
function useNamedStep(d: DrillController) {
	const named = useContext(DrillNamed);
	const { state } = d;
	const [first] = d.path;
	useEffect(() => {
		if (state !== undefined) named(state, first);
	}, [named, state, first]);
}

function Panel({ d, ...props }: PanelOptions & { d: DrillController }) {
	const format = useDashboards();
	const title = props.title ?? format.messages.drillTitle;
	const landmark = usePanelLandmark(title);
	const panel = useRef<HTMLElement>(null);
	useFocusReturn(panel, widgetOf(d.state), landmark.role === "presentation");
	const comparison = isComparison(d);
	const wide = comparison || showsFields(d.state);
	// An explicit Records request (including the tile's Rows action) opens the records immediately.
	const [peek, expand] = usePeek(wide, explicitRecords(d));
	const siblings = useContext(DrillSiblings);
	useNamedStep(d);
	if (d.state === undefined) return null;
	const close = props.onClose ?? d.close;
	return (
		<aside
			ref={panel}
			className="dd-panel dd-drill"
			{...landmark}
			data-peek={peek}
			data-wide={wide || undefined}
			onKeyDown={(event) => {
				closeOnEscape(event, close);
				stepOnArrow(event, siblings);
			}}
		>
			<PanelHead d={d} title={title} close={close} wide={wide} />
			{peek ? (
				<SeeRows d={d} onExpand={expand} />
			) : (
				<>
					{comparison ? null : <Tabs d={d} />}
					<Main d={d} props={props} close={close} />
					{props.actions === undefined ? null : (
						<div className="dd-panel-foot">{props.actions}</div>
					)}
				</>
			)}
		</aside>
	);
}

/**
 * The rows behind a mark, beside the dashboard or wherever the host places it: the path as
 * breadcrumbs, the value and the rows behind it, the views (Breakdown, Over time, Items, and
 * Explanation for a formula), each a click deeper. It sits on `useDrill` (its own, or the
 * host's `controller`); its state is the host's, told back through `onStateChange` with
 * whether Back should undo the change. Closing gives focus back to what opened it.
 */
export function DrillPanel(props: DrillPanelProps) {
	const { controller } = props;
	if (controller !== undefined) return <Panel {...props} d={controller} />;
	return <OwnController {...props} />;
}
