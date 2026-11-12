import type { Widget } from "@derive-dashboards/core";
import { useDashboards } from "../context";
import { CalcSection } from "./Calcs";
import { FilterSection } from "./Filters";
import { GroupSection } from "./Groups";
import { Preview } from "./Preview";
import { Chip, MeasureSection, TimeSection } from "./Sections";
import { type Builder, useBuilder } from "./useBuilder";

export type WidgetBuilderProps = {
	/** The widget to edit; none starts empty. */
	initial?: Widget;
	onSave: (widget: Widget) => void;
	onCancel: () => void;
	/** The back link's text: where Cancel returns to, such as the dashboard's title. */
	backLabel?: string;
	/** The save button's text; "Save" by default. */
	saveLabel?: string;
};

const KINDS = ["number", "line", "bar", "table"] as const;

/** The title, typed in place, then Cancel and Save. */
function Header({
	b,
	onSave,
	onCancel,
	saveLabel,
}: { b: Builder } & Omit<WidgetBuilderProps, "initial">) {
	const { messages } = useDashboards();
	const widget = b.widget;
	return (
		<header className="dd-builder-header">
			<input
				className="dd-builder-title"
				aria-label="Title"
				placeholder={messages.untitledWidget}
				value={b.state.title}
				onChange={(event) => {
					b.setTitle(event.target.value);
				}}
			/>
			<button type="button" className="dd-button dd-quiet" onClick={onCancel}>
				{messages.cancel}
			</button>
			<button
				type="button"
				className="dd-button dd-primary"
				disabled={widget === undefined || b.preview.error !== undefined}
				onClick={() => {
					if (widget !== undefined) onSave(widget);
				}}
			>
				{saveLabel ?? messages.save}
			</button>
		</header>
	);
}

/** The chart kinds, over the preview. */
function Kinds({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	if (b.state.query === undefined) return null;
	return (
		<fieldset className="dd-chips dd-kinds" aria-label="Chart">
			{KINDS.map((k) => (
				<Chip
					key={k}
					on={b.state.kind === k}
					label={messages.kinds[k] ?? k}
					onClick={() => {
						b.setKind(k);
					}}
				/>
			))}
		</fieldset>
	);
}

/**
 * The widget builder: one full page. Pick a measure by searching, then group, filter, add a
 * calculation; the chart redraws on every change. Saving hands the widget to `onSave`, so the
 * same builder adds to a dashboard's draft or anywhere a host keeps widgets.
 */
export function WidgetBuilder({ initial, backLabel, ...actions }: WidgetBuilderProps) {
	const b = useBuilder(initial);
	return (
		<div className="dd-builder">
			{backLabel === undefined ? null : (
				<button type="button" className="dd-back" onClick={actions.onCancel}>
					‹ {backLabel}
				</button>
			)}
			<Header b={b} {...actions} />
			<div className="dd-builder-body">
				<div className="dd-builder-panel">
					<MeasureSection b={b} />
					<TimeSection b={b} />
					<GroupSection b={b} />
					<FilterSection b={b} />
					<CalcSection b={b} />
				</div>
				<div className="dd-builder-main">
					<Kinds b={b} />
					<Preview b={b} data />
				</div>
			</div>
		</div>
	);
}
