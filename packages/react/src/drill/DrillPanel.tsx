import type { DrillCrumb, DrillState } from "@derive-to/dashboards-core";
import {
	type ComponentType,
	type KeyboardEvent,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
} from "react";
import { useDashboards } from "../context";
import { formatHeadline } from "../headline";
import { useDashboardMotion } from "../motion";
import { PointNote } from "../notes/PointNote";
import { Beside, stepOnArrow } from "./Beside";
import { Tabs } from "./DrillTabs";
import {
	crumbText,
	DrillHead,
	FieldLine,
	pathPeriod,
	Steps,
	Title,
	useStepName,
	Value,
} from "./Header";
import type { ItemOptions } from "./Items";
import { DrillColumn, DrillLink, DrillNamed, DrillSiblings, type Siblings } from "./modal-context";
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
	const d = useDrill({ state: props.state, onStateChange: props.onStateChange });
	return <Panel {...props} d={d} />;
}

/**
 * Escape closes the drill; the dashboard's own Escape would close it again, so it stops here. An
 * Escape a control inside already took (a host's open list, portaled but bubbling here) is its own.
 */
function closeOnEscape(event: KeyboardEvent, close: () => void) {
	if (event.key !== "Escape" || event.defaultPrevented) return;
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
	return last?.kind === "total";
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

/** The marks beside this one are the tile's: only while the step shown is that mark itself. */
function useBeside(d: DrillController) {
	const beside = useContext(DrillSiblings);
	return d.state?.path.length === 1 ? beside : undefined;
}

/** The first answer is on its way: no step is named yet. */
const isWaiting = (d: DrillController) => d.status === "loading" && d.path.length === 0;

/**
 * What the drill is of. The steps before it, then its name and its value: while the answer is
 * on its way the name's place is held, so nothing under it jumps when it comes.
 */
function Subject(props: { d: DrillController; title: string; name: string; over: ReactNode }) {
	const { d, title } = props;
	const format = useDashboards();
	const countAt = useCountAt(d);
	const zone = d.summary?.receipt.calendar.timezone;
	const parent = d.path.at(-2);
	const waiting = isWaiting(d);
	return (
		<div className="dd-drill-subject" aria-busy={waiting || undefined}>
			<Steps path={d.path} timeZone={zone} countAt={countAt} onGoTo={d.goTo} />
			<Title
				name={props.name}
				step={JSON.stringify(d.state?.path)}
				waiting={waiting}
				over={props.over}
			/>
			{d.summary === undefined ? null : (
				<Value
					summary={d.summary}
					period={pathPeriod(d.path)}
					parent={parentText(parent, title, (c) => crumbText(c, format, zone))}
					onRefresh={d.retry}
				/>
			)}
			{waiting ? null : (
				<PointNote state={d.state} path={d.path} calendar={d.summary?.receipt.calendar} />
			)}
		</div>
	);
}

/**
 * What the head's row says before its buttons: which tile the drill is of, and the way back.
 * The whole tile's own step is named by the tile's title, large, right under the head: said
 * there too it was read twice (a number tile's drill, a tile's Rows).
 */
function useHeadWords(d: DrillController, title: string) {
	const comparison = isComparison(d);
	const named = !comparison && ofWholeTile(d);
	return {
		comparison,
		source: named ? undefined : title,
		onRoot: comparison ? undefined : rootLink(d),
		onBack: hasParent(d) ? d.back : undefined,
	};
}

/** The step as it is named, and the marks beside it. */
function useStep(d: DrillController, title: string) {
	const siblings = useBeside(d);
	const step = useStepName({
		crumb: d.path.at(-1),
		range: d.summary?.range,
		title,
		timeZone: d.summary?.receipt.calendar.timezone,
		waiting: isWaiting(d),
		siblings,
	});
	return { ...step, siblings };
}

/**
 * The picture of the tile the dashboard's modal gives to draw over the details, for every step
 * but in a view that takes the width. A hairline under it, the sheet's whole width.
 */
function Top({ wide }: { wide: boolean }) {
	const top = useContext(DrillColumn)?.top;
	if (top === undefined || top === null || wide) return null;
	return <div className="dd-drill-ontop">{top}</div>;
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
	const share = useContext(DrillLink);
	const said = useHeadWords(d, title);
	const step = useStep(d, title);
	// The heading names the tile itself (no answer has named a step): the head does not say it again.
	const head = step.name === said.source ? { ...said, source: undefined } : said;
	// In the dashboard's modal the arrows along the marks sit in the top row, where nothing
	// moves them; elsewhere beside the field's label.
	const above = useContext(DrillColumn)?.marksAbove === true;
	if (head.comparison)
		return <DrillHead title={head.source} onBack={head.onBack} share={share} onClose={close} />;
	return (
		<>
			<DrillHead
				title={head.source}
				onRoot={head.onRoot}
				onBack={head.onBack}
				share={share}
				onClose={close}
			>
				{above ? <Marks siblings={step.siblings} /> : null}
			</DrillHead>
			<Top wide={wide} />
			<Subject
				d={d}
				title={title}
				name={step.name}
				over={<FieldLine field={step.field} siblings={above ? undefined : step.siblings} />}
			/>
		</>
	);
}

/** The arrows along the tile's marks, in the top row: at its end, before Share and Close. */
function Marks({ siblings }: { siblings: Siblings | undefined }) {
	return siblings === undefined ? null : <Beside siblings={siblings} />;
}

/** Tells the dashboard's modal whether an answer is on its way, so its height waits for it. */
function useBusy(d: DrillController) {
	const busy = useContext(DrillColumn)?.busy;
	const now = d.status === "loading" || d.updating;
	useHere(() => {
		busy?.(now);
	}, [busy, now]);
}

const useHere = typeof document === "undefined" ? useEffect : useLayoutEffect;

/**
 * A new step (deeper, Back, the trail, the next mark, the whole tile) starts at the column's
 * top, its name in view; a view of the same step keeps the column where it is.
 */
function useStepAtTop(d: DrillController) {
	const toTop = useContext(DrillColumn)?.toTop;
	const step = JSON.stringify([d.state?.path, d.state?.entry]);
	const first = useRef(step);
	useHere(() => {
		if (step === first.current) return;
		first.current = step;
		toTop?.();
	}, [toTop, step]);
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
	const { mode } = useDashboardMotion();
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
	useBusy(d);
	useStepAtTop(d);
	if (d.state === undefined) return null;
	const close = props.onClose ?? d.close;
	return (
		<aside
			ref={panel}
			className="dd-panel dd-drill"
			data-dd-motion={mode}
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
