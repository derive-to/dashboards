import type { DrillCrumb, DrillState } from "@derive-to/dashboards-core";
import { type ComponentType, type KeyboardEvent, type ReactNode, useRef } from "react";
import { useDashboards } from "../context";
import { Tabs } from "./DrillTabs";
import { Crumbs, crumbText, DrillHead, pathPeriod, Value } from "./Header";
import type { ItemOptions } from "./Items";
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
const hasParent = (d: DrillController) => showsFields(d.state) || (d.state?.path.length ?? 0) > 1;

function PanelHead({ d, title, close }: { d: DrillController; title: string; close: () => void }) {
	const format = useDashboards();
	const comparison = isComparison(d);
	const zone = d.summary?.receipt.calendar.timezone;
	const parent = d.path.at(-2);
	return (
		<>
			<DrillHead
				title={title}
				step={JSON.stringify(d.state?.path)}
				onRoot={comparison ? undefined : rootLink(d)}
				onBack={hasParent(d) ? d.back : undefined}
				onClose={close}
			>
				{comparison ? null : <Crumbs path={d.path} timeZone={zone} onGoTo={d.goTo} />}
			</DrillHead>
			{d.summary === undefined || comparison ? null : (
				<Value
					summary={d.summary}
					period={pathPeriod(d.path)}
					parent={parentText(parent, title, (c) => crumbText(c, format, zone))}
					onRefresh={d.retry}
				/>
			)}
		</>
	);
}

const explicitRecords = (d: DrillController) => d.state?.view?.by === "items";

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
			}}
		>
			<PanelHead d={d} title={title} close={close} />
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
