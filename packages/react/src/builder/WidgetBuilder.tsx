import {
	type Control,
	controlFields,
	type DateRange,
	DESCRIPTION_MOST,
	type QueryAnswer,
	type StoredQuery,
	TITLE_MOST,
	type Widget,
} from "@derive-to/dashboards-core";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { useDashboardMotion } from "../motion";
import { Input, Textarea } from "../primitives";
import { availableKinds, missingQuery } from "../tile-queries";
import type { BuilderState } from "./base";
import { CalcSection } from "./Calcs";
import { ClearedOptions, DisplayOptions } from "./DisplayOptions";
import { FilterSection, KeptLocked, OwnFilter } from "./Filters";
import { FavoriteFields, type Favorites, GroupSection } from "./Groups";
import { KindNeeds } from "./KindNeeds";
import { MeasureSection } from "./Measures";
import { Preview } from "./Preview";
import { Chip, KeptNote, OpenSection } from "./Sections";
import { SortSection } from "./Sort";
import { type BuiltSlots, SlotsContext, useBuilt } from "./slots";
import { TimeSection } from "./Time";
import { type Builder, type HeldBuilder, useBuilder, useEscapeToLeave } from "./useBuilder";
import { kindLine } from "./words";

export type WidgetBuilderProps = {
	/** The widget to edit; none starts empty. */
	initial?: Widget;
	/**
	 * Saves the widget built. A host that holds the state (`state`) and saves with a button of
	 * its own leaves both out: the header is then the title alone.
	 */
	onSave?: (widget: Widget) => void;
	onCancel?: () => void;
	/** The back link's text: where Cancel returns to, such as the dashboard's title. */
	backLabel?: string;
	/** The save button's text; "Save" by default. */
	saveLabel?: string;
	/** The dashboard's controls, to say under the chart which of its filters the widget follows. */
	controls?: readonly Control[];
	/**
	 * The dates a new query starts on: the dashboard's, so the widget reads what the tiles
	 * around it read. The last 7 days where none is given. A host that holds the state sets it
	 * there (`builderState(widget, range)`).
	 */
	startRange?: DateRange;
	/** While the host saves: Save waits. */
	saving?: boolean;
	/** Retry the previous save with its original inputs. */
	retrySave?: () => void;
	/** Why the last save was refused, shown under the title; what was built is kept. */
	error?: string;
	/**
	 * The builder's state, held by the host: to keep it in an address, undo a change, or let an
	 * agent make one. With it, `initial` is not read; `builderState(widget)` makes one of a widget.
	 */
	state?: BuilderState;
	/** The next state, on each change of a builder whose state the host holds. */
	onStateChange?: (next: BuilderState) => void;
	/**
	 * The host's own filter editor, for an engine that filters in its own words: drawn over the
	 * preview, in place of the Filters section. The host keeps what is picked in the query it
	 * holds (its `params`), so the preview reads with it and the saved widget carries it.
	 */
	filters?: ReactNode;
	/**
	 * A host's own controls inside the panel's sections, each drawn under the kit's and given
	 * the builder: to add an entry the meta does not list (a member that takes a parameter, with
	 * the name it should show), or an option of the host's own kept on the widget.
	 */
	extras?: BuilderExtras;
	/**
	 * Whether Options offers the widget as JSON to copy, for an agent or a dashboard kept in
	 * code. On unless the host turns it off, for a page whose people never keep one in code.
	 */
	copyJson?: boolean;
	/**
	 * Locks the parts of a filter the builder cannot edit (a condition on a field the listing
	 * does not hold): they cannot be removed. For a host whose measures are defined by such a part.
	 */
	keptLocked?: boolean;
	/** Fields listed first when grouping, with a star to change them where the host allows. */
	favorites?: Favorites;
	/** Each answer the preview draws, as it arrives: for a host that counts or records results. */
	onResult?: (answer: QueryAnswer) => void;
};

/** A host's own controls for the sections that take them, each made from the builder. */
export type BuilderExtras = {
	measures?: (b: Builder) => ReactNode;
	groups?: (b: Builder) => ReactNode;
	options?: (b: Builder) => ReactNode;
};

/** Where a change goes in a builder whose host holds the state and takes no change. */
const HELD_STILL = (): void => {};

/** Escape in a builder with no Cancel of its own: the host's page keeps it. */
const STAYS = (): void => {};

/** The usual kinds first; any other renderer the host registered follows, by its kind. */
const USUAL = ["number", "line", "bar", "table"];

// HTML boolean attributes can take their own name as a string. React 18 forwards
// this spelling to the DOM and server HTML, and React 19 treats it as true.
const INERT: Readonly<Record<string, string>> = { inert: "inert" };

function kindsOf(known: string[]): string[] {
	return [...USUAL.filter((k) => known.includes(k)), ...known.filter((k) => !USUAL.includes(k))];
}

type HeaderProps = { b: Builder } & Pick<
	WidgetBuilderProps,
	"onSave" | "onCancel" | "saveLabel" | "saving" | "retrySave"
>;

/** Cancel and Save, each only where the host gave one. */
function HeaderActions({ b, onSave, onCancel, saveLabel, saving, retrySave }: HeaderProps) {
	const { messages, renderers } = useDashboards();
	const widget = useBuilt(b);
	const missing = missingQuery(renderers[b.state.kind], widget);
	return (
		<>
			{onCancel === undefined ? null : (
				<button
					type="button"
					className="dd-button dd-quiet"
					data-builder-cancel=""
					onClick={onCancel}
				>
					{messages.cancel}
				</button>
			)}
			{onSave === undefined && retrySave === undefined ? null : (
				<button
					type="button"
					className="dd-button dd-primary"
					disabled={
						saving === true ||
						missing !== undefined ||
						(retrySave === undefined && (widget === undefined || b.preview.error !== undefined))
					}
					onClick={() => {
						if (retrySave !== undefined) retrySave();
						else if (widget !== undefined) onSave?.(widget);
					}}
				>
					{retrySave === undefined ? (saveLabel ?? messages.save) : messages.retrySave}
				</button>
			)}
		</>
	);
}

/** The title, typed in place, then Cancel and Save. */
function Header({ b, ...actions }: HeaderProps) {
	const { messages } = useDashboards();
	// The builder replaces the page. A widget being edited starts on its name; a new one starts
	// on the search for its measure, which names it (the picker takes focus as it opens).
	const title = useRef<HTMLInputElement>(null);
	const editing = b.state.base !== undefined;
	useEffect(() => {
		if (editing) title.current?.focus();
	}, [editing]);
	return (
		<header className="dd-builder-header">
			{/* A heading typed in place, the kit's own: never the host's boxed field. */}
			<input
				ref={title}
				className="dd-builder-title"
				aria-label={messages.widgetTitle}
				placeholder={messages.untitledWidget}
				// No more than a title may hold: a longer one is refused only on Save.
				maxLength={TITLE_MOST}
				value={b.state.title}
				readOnly={actions.saving === true || actions.retrySave !== undefined}
				onChange={(event) => {
					b.setTitle(event.target.value);
				}}
			/>
			<HeaderActions b={b} {...actions} />
		</header>
	);
}

/** The line under the title that says what the tile shows, once it has a measure. */
function Description({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	if (b.state.query === undefined) return null;
	return (
		<Input
			className="dd-builder-description"
			aria-label={messages.description}
			placeholder={messages.descriptionHint}
			maxLength={DESCRIPTION_MOST}
			value={b.state.description ?? ""}
			onChange={(event) => {
				b.setDescription(event.target.value);
			}}
		/>
	);
}

/** The queries of a kind that asks more than one, to pick which is edited. */
function Slots({ names, slot, pick }: BuiltSlots) {
	const { messages } = useDashboards();
	if (names.length < 2) return null;
	return (
		<fieldset className="dd-chips dd-kinds" aria-label={messages.queries}>
			{names.map((name) => (
				<Chip
					key={name}
					on={name === slot}
					label={sentence(name)}
					onClick={() => {
						pick(name);
					}}
				/>
			))}
		</fieldset>
	);
}

/** A query's name as a word: "Target". */
const sentence = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * The chart kinds the provider can draw, over the preview, from the first screen on: what can
 * be made is in sight before a measure is picked, and a kind picked first is kept.
 */
function Kinds({ b }: { b: Builder }) {
	const { messages, renderers } = useDashboards();
	const slots = useContext(SlotsContext);
	if (slots !== undefined) return <Slots {...slots} />;
	return (
		<fieldset className="dd-chips dd-kinds" aria-label={messages.chartKinds}>
			{kindsOf(availableKinds(renderers, b.state.base)).map((k) => (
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

/**
 * The dashboard controls a widget follows: a date range when its query has time and it does
 * not keep its own; a filter on one of its source's fields (`controlFields`), and a filter for
 * each source, unless it keeps its own filters.
 */
function followed(
	controls: readonly Control[],
	query: StoredQuery,
	keeps: { dates: boolean; filters: boolean },
): string[] {
	const onSource = (field: string) => field.startsWith(`${query.source}.`);
	return controls.flatMap((c) => {
		if (c.kind === "date_range") return query.time === undefined || keeps.dates ? [] : [c.label];
		if (keeps.filters) return [];
		if (c.kind === "filter") return controlFields(c).some((f) => onSource(f)) ? [c.label] : [];
		return c.kind === "filters" ? [c.label] : [];
	});
}

/** One plain line: which of the dashboard's filters this widget will follow there. */
function DashboardNote({ b, controls }: { b: Builder; controls: readonly Control[] | undefined }) {
	const { messages } = useDashboards();
	const query = b.state.query;
	if (controls === undefined || query === undefined) return null;
	const display = b.state.display ?? {};
	const keeps = { dates: display.keepDateRange === true, filters: display.keepFilters === true };
	return (
		<p className="dd-builder-note">{messages.followsFilters(followed(controls, query, keeps))}</p>
	);
}

/** The widget as JSON, to hand to an agent or keep in code; shown to copy by hand where the clipboard refuses. */
export function CopyJson({ widget }: { widget: Widget }) {
	const { messages } = useDashboards();
	const [copied, setCopied] = useState<"no" | "yes" | "refused">("no");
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
		<>
			<button type="button" className="dd-button" onClick={() => void copy()}>
				{copied === "yes" ? messages.copied : messages.copyJson}
			</button>
			{copied === "refused" ? (
				<>
					<p className="dd-builder-note" role="status">
						{messages.copyByHand}
					</p>
					<Textarea
						className="dd-builder-json"
						readOnly
						value={json}
						aria-label={messages.copyJson}
						ref={(el) => el?.select()}
					/>
				</>
			) : null}
		</>
	);
}

/**
 * How the tile looks, a host's own options, then the widget as JSON where the host offers it.
 * It shows once the widget has a measure, open.
 */
function OptionsSection(props: { b: Builder; extra?: ReactNode; copies: boolean }) {
	const { messages } = useDashboards();
	const widget = props.b.widget;
	if (widget === undefined) return null;
	return (
		<details className="dd-builder-section" open>
			<summary>{messages.options}</summary>
			<DisplayOptions b={props.b} />
			{props.extra}
			{props.copies ? <CopyJson widget={widget} /> : null}
		</details>
	);
}

/** A host's controls for each section, made from the builder; none where the host gave none. */
function extrasOf(extras: BuilderExtras | undefined, b: Builder) {
	return {
		measures: extras?.measures?.(b),
		groups: extras?.groups?.(b),
		options: extras?.options?.(b),
	};
}

/** The state a host holds, when it gave both the state and where each change goes. */
function heldOf(
	state: BuilderState | undefined,
	onChange: WidgetBuilderProps["onStateChange"],
): HeldBuilder | undefined {
	// A state given with nowhere for a change to go is held as it is: the host shows a widget
	// it does not let change, never a builder that silently keeps a state of its own.
	return state === undefined ? undefined : { state, onChange: onChange ?? HELD_STILL };
}

/** Tells the host each answer the preview draws, once each. */
function useResult(answer: QueryAnswer | undefined, told: WidgetBuilderProps["onResult"]) {
	const latest = useRef(told);
	latest.current = told;
	useEffect(() => {
		if (answer !== undefined) latest.current?.(answer);
	}, [answer]);
}

/** The host's own filter editor over the preview, where it gave one. */
function HostFilters({ filters }: { filters: ReactNode }) {
	return filters === undefined ? null : <div className="dd-builder-filters">{filters}</div>;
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
	startRange,
	error,
	state,
	onStateChange,
	filters,
	extras,
	copyJson,
	keptLocked,
	onResult,
	favorites,
	...actions
}: WidgetBuilderProps) {
	const { mode } = useDashboardMotion();
	const b = useBuilder(initial, heldOf(state, onStateChange), startRange);
	// A state given with nowhere for a change to go: the widget is shown, and nothing edits it.
	const still = state !== undefined && onStateChange === undefined;
	const { messages } = useDashboards();
	const extra = extrasOf(extras, b);
	// A new widget opens on its measure; an existing one opens folded, each part one line.
	const [fold, setFold] = useState({
		open: b.state.base === undefined ? messages.measure : undefined,
		search: false,
	});
	const setOpen = (open: string | undefined, search = false) => {
		setFold({ open, search });
	};
	const root = useRef<HTMLDivElement>(null);
	useEscapeToLeave(root, JSON.stringify(b.widget), actions.onCancel ?? STAYS);
	useResult(b.preview.answer, onResult);
	return (
		<div
			className="dd-builder"
			data-dd-motion={mode}
			ref={root}
			data-empty={b.state.query === undefined}
			{...(still ? INERT : {})}
		>
			{backLabel === undefined ? null : (
				<button type="button" className="dd-back" onClick={actions.onCancel}>
					‹ {backLabel}
				</button>
			)}
			<Header b={b} {...actions} />
			<Description b={b} />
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
						<KeptLocked.Provider value={keptLocked === true}>
							<OwnFilter.Provider value={filters === undefined}>
								<FavoriteFields.Provider value={favorites}>
									<MeasureSection b={b} extra={extra.measures} />
									<TimeSection b={b} />
									<GroupSection b={b} extra={extra.groups} />
									{filters === undefined ? <FilterSection b={b} /> : null}
									<SortSection b={b} />
									<CalcSection b={b} />
								</FavoriteFields.Provider>
							</OwnFilter.Provider>
						</KeptLocked.Provider>
						<OptionsSection b={b} extra={extra.options} copies={copyJson !== false} />
					</div>
					<div className="dd-builder-main">
						<HostFilters filters={filters} />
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
