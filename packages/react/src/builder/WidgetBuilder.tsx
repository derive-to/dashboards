import type { Control, StoredQuery, Widget } from "@derive-to/dashboards-core";
import { useEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { CalcSection } from "./Calcs";
import { FilterSection } from "./Filters";
import { GroupSection } from "./Groups";
import { Preview } from "./Preview";
import { Chip, KeptNote, MeasureSection } from "./Sections";
import { TimeSection } from "./Time";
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
	/** The dashboard's controls, to say under the chart which of its filters the widget follows. */
	controls?: readonly Control[];
	/** While the host saves: Save waits. */
	saving?: boolean;
	/** Why the last save was refused, shown under the title; what was built is kept. */
	error?: string;
};

/** The usual kinds first; any other renderer the host registered follows, by its kind. */
const USUAL = ["number", "line", "bar", "table"];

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
}: { b: Builder } & Omit<WidgetBuilderProps, "initial" | "controls">) {
	const { messages } = useDashboards();
	const widget = b.widget;
	// The builder replaces the page: focus starts on the widget's name.
	const title = useRef<HTMLInputElement>(null);
	useEffect(() => {
		title.current?.focus();
	}, []);
	return (
		<header className="dd-builder-header">
			<input
				ref={title}
				className="dd-builder-title"
				aria-label={messages.widgetTitle}
				placeholder={messages.untitledWidget}
				value={b.state.title}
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
				disabled={widget === undefined || b.preview.error !== undefined || saving === true}
				onClick={() => {
					if (widget !== undefined) onSave(widget);
				}}
			>
				{saveLabel ?? messages.save}
			</button>
		</header>
	);
}

/** The chart kinds the provider can draw, over the preview. */
function Kinds({ b }: { b: Builder }) {
	const { messages, renderers } = useDashboards();
	if (b.state.query === undefined) return null;
	return (
		<fieldset className="dd-chips dd-kinds" aria-label={messages.chartKinds}>
			{kindsOf(renderers).map((k) => (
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

/** Rare things, folded: the widget as JSON, to hand to an agent or keep in code. */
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
		<details className="dd-builder-section">
			<summary>{messages.options}</summary>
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

/** Whether a key went to a field the person is typing in, where Escape is theirs. */
const isTyping = (event: KeyboardEvent) =>
	event.target instanceof HTMLElement &&
	event.target.closest("input, textarea, select, [contenteditable]") !== null;

/**
 * Escape leaves an untouched builder as Cancel does, unless a picker already took it. With
 * unsaved work it never throws it away: outside a field it moves focus to Cancel, so leaving
 * is one more deliberate key; in a field it is the field's.
 */
function useEscapeToLeave(widget: string, onCancel: () => void) {
	const start = useRef(widget);
	const latest = useRef({ widget, onCancel });
	latest.current = { widget, onCancel };
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			// Another part of the page (a second dashboard, the host's own UI) keeps its Escape.
			const at = event.target instanceof Element ? event.target : null;
			if (at !== null && at !== document.body && at.closest(".dd-builder") === null) return;
			if (latest.current.widget === start.current) latest.current.onCancel();
			else if (!isTyping(event))
				document.querySelector<HTMLElement>("[data-builder-cancel]")?.focus();
		};
		globalThis.addEventListener("keydown", onKey);
		return () => {
			globalThis.removeEventListener("keydown", onKey);
		};
	}, []);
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
	const b = useBuilder(initial);
	useEscapeToLeave(JSON.stringify(b.widget), actions.onCancel);
	return (
		<div className="dd-builder">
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
			<div className="dd-builder-body">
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
					<DashboardNote b={b} controls={controls} />
					<KeptNote b={b} />
					<Preview b={b} data />
				</div>
			</div>
		</div>
	);
}
