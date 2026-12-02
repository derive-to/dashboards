import {
	type Control,
	type StoredQuery,
	TITLE_MOST,
	type Widget,
} from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { useDashboardMotion } from "../motion";
import { CalcSection } from "./Calcs";
import { ClearedOptions, DisplayOptions } from "./DisplayOptions";
import { FilterSection } from "./Filters";
import { GroupSection } from "./Groups";
import { KindNeeds } from "./KindNeeds";
import { Preview } from "./Preview";
import { Chip, KeptNote, MeasureSection, OpenSection } from "./Sections";
import { TimeSection } from "./Time";
import { type Builder, useBuilder, useEscapeToLeave } from "./useBuilder";
import { kindLine } from "./words";

export type WidgetBuilderProps = {
	/** The widget to edit; none starts empty. */
	initial?: Widget;
	onSave: (widget: Widget) => void;
	onCancel: () => void;
	/** The back link's text: where Cancel returns to, such as the dashboard's title. */
	backLabel?: string;
	/** The save button's text; "Save" by default. */
	saveLabel?: string;
	/** The dashboard's controls, to say under the chart which of its filters the widget follows. */
	controls?: readonly Control[];
	/** While the host saves: Save waits. */
	saving?: boolean;
	/** Retry the previous save with its original inputs. */
	retrySave?: () => void;
	/** Why the last save was refused, shown under the title; what was built is kept. */
	error?: string;
};

/** The usual kinds first; any other renderer the host registered follows, by its kind. */
const USUAL = ["number", "line", "bar", "table"];

// HTML boolean attributes can take their own name as a string. React 18 forwards
// this spelling to the DOM and server HTML, and React 19 treats it as true.
const INERT: Readonly<Record<string, string>> = { inert: "inert" };

function kindsOf(renderers: Record<string, unknown>): string[] {
	const known = Object.keys(renderers);
	return [...USUAL.filter((k) => known.includes(k)), ...known.filter((k) => !USUAL.includes(k))];
}

/** The title, typed in place, then Cancel and Save. */
function Header({
	b,
	onSave,
	onCancel,
	saveLabel,
	saving,
	retrySave,
}: { b: Builder } & Omit<WidgetBuilderProps, "initial" | "controls">) {
	const { messages } = useDashboards();
	const widget = b.widget;
	// The builder replaces the page. A widget being edited starts on its name; a new one starts
	// on the search for its measure, which names it (the picker takes focus as it opens).
	const title = useRef<HTMLInputElement>(null);
	const editing = b.state.base !== undefined;
	useEffect(() => {
		if (editing) title.current?.focus();
	}, [editing]);
	return (
		<header className="dd-builder-header">
			<input
				ref={title}
				className="dd-builder-title"
				aria-label={messages.widgetTitle}
				placeholder={messages.untitledWidget}
				// No more than a title may hold: a longer one is refused only on Save.
				maxLength={TITLE_MOST}
				value={b.state.title}
				readOnly={saving === true || retrySave !== undefined}
				onChange={(event) => {
					b.setTitle(event.target.value);
				}}
			/>
			<button
				type="button"
				className="dd-button dd-quiet"
				data-builder-cancel=""
				onClick={onCancel}
			>
				{messages.cancel}
			</button>
			<button
				type="button"
				className="dd-button dd-primary"
				disabled={
					saving === true ||
					(retrySave === undefined && (widget === undefined || b.preview.error !== undefined))
				}
				onClick={() => {
					if (retrySave !== undefined) retrySave();
					else if (widget !== undefined) onSave(widget);
				}}
			>
				{retrySave === undefined ? (saveLabel ?? messages.save) : messages.retrySave}
			</button>
		</header>
	);
}

/**
 * The chart kinds the provider can draw, over the preview, from the first screen on: what can
 * be made is in sight before a measure is picked, and a kind picked first is kept.
 */
function Kinds({ b }: { b: Builder }) {
	const { messages, renderers } = useDashboards();
	return (
		<fieldset className="dd-chips dd-kinds" aria-label={messages.chartKinds}>
			{kindsOf(renderers).map((k) => (
				<Chip
					key={k}
					on={b.state.kind === k}
					label={messages.kinds[k] ?? k}
					title={kindLine(messages, k)}
					onClick={() => {
						b.setKind(k);
					}}
				/>
			))}
		</fieldset>
	);
}

/** The dashboard controls a query follows: a date range when it has time, a filter on its source. */
function followed(controls: readonly Control[], query: StoredQuery): string[] {
	return controls.flatMap((c) => {
		if (c.kind === "date_range") return query.time === undefined ? [] : [c.label];
		if (c.kind === "filter") return c.member.startsWith(`${query.source}.`) ? [c.label] : [];
		return [];
	});
}

/** One plain line: which of the dashboard's filters this widget will follow there. */
function DashboardNote({ b, controls }: { b: Builder; controls: readonly Control[] | undefined }) {
	const { messages } = useDashboards();
	const query = b.state.query;
	if (controls === undefined || query === undefined) return null;
	return <p className="dd-builder-note">{messages.followsFilters(followed(controls, query))}</p>;
}

/**
 * How the tile looks, then the widget as JSON, to hand to an agent or keep in code. It shows
 * once the widget has a measure, open.
 */
function OptionsSection({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const [copied, setCopied] = useState<"no" | "yes" | "refused">("no");
	const widget = b.widget;
	if (widget === undefined) return null;
	const json = JSON.stringify(widget, null, 2);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(json);
			setCopied("yes");
		} catch {
			// No clipboard (an insecure page, a refused permission): the JSON to copy by hand.
			setCopied("refused");
		}
	};
	return (
		<details className="dd-builder-section" open>
			<summary>{messages.options}</summary>
			<DisplayOptions b={b} />
			<button type="button" className="dd-button" onClick={() => void copy()}>
				{copied === "yes" ? messages.copied : messages.copyJson}
			</button>
			{copied === "refused" ? (
				<>
					<p className="dd-builder-note" role="status">
						{messages.copyByHand}
					</p>
					<textarea
						className="dd-builder-json"
						readOnly
						value={json}
						aria-label={messages.copyJson}
						ref={(el) => el?.select()}
					/>
				</>
			) : null}
		</details>
	);
}

/**
 * The widget builder: one full page. Pick a measure by searching, then group, filter, add a
 * calculation; the chart redraws on every change. Saving hands the widget to `onSave`, so the
 * same builder adds to a dashboard's draft or anywhere a host keeps widgets.
 */
export function WidgetBuilder({
	initial,
	backLabel,
	controls,
	error,
	...actions
}: WidgetBuilderProps) {
	const { mode } = useDashboardMotion();
	const b = useBuilder(initial);
	const { messages } = useDashboards();
	// A new widget opens on its measure; an existing one opens folded, each part one line.
	const [fold, setFold] = useState({
		open: initial === undefined ? messages.measure : undefined,
		search: false,
	});
	const setOpen = (open: string | undefined, search = false) => {
		setFold({ open, search });
	};
	const root = useRef<HTMLDivElement>(null);
	useEscapeToLeave(root, JSON.stringify(b.widget), actions.onCancel);
	return (
		<div
			className="dd-builder"
			data-dd-motion={mode}
			ref={root}
			data-empty={b.state.query === undefined}
		>
			{backLabel === undefined ? null : (
				<button type="button" className="dd-back" onClick={actions.onCancel}>
					‹ {backLabel}
				</button>
			)}
			<Header b={b} {...actions} />
			{error === undefined ? null : (
				<p className="dd-builder-error" role="alert">
					{error}
				</p>
			)}
			<div
				className="dd-builder-body"
				{...(actions.saving === true || actions.retrySave !== undefined ? INERT : {})}
			>
				{/* One section open at a time, for the panel and for what opens one from beside the preview. */}
				<OpenSection.Provider value={{ ...fold, setOpen }}>
					<div className="dd-builder-panel">
						<MeasureSection b={b} />
						<TimeSection b={b} />
						<GroupSection b={b} />
						<FilterSection b={b} />
						<CalcSection b={b} />
						<OptionsSection b={b} />
					</div>
					<div className="dd-builder-main">
						<Kinds b={b} />
						<KindNeeds b={b} />
						<DashboardNote b={b} controls={controls} />
						<KeptNote b={b} />
						<ClearedOptions b={b} />
						<Preview b={b} data />
					</div>
				</OpenSection.Provider>
			</div>
		</div>
	);
}
