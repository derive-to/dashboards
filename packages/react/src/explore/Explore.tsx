import {
	carriedApart,
	type DateRange,
	encodeExplore,
	type Left,
	TITLE_MOST,
	type Widget,
} from "@derive-to/dashboards-core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type BuilderState, emptyBuilder, widgetOf } from "../builder/base";
import { ClearedOptions } from "../builder/DisplayOptions";
import { KeptLocked, OwnFilter, useTest } from "../builder/Filters";
import { FavoriteFields } from "../builder/Groups";
import { KeptNote } from "../builder/Sections";
import { type Builder, useBuilder } from "../builder/useBuilder";
import type { BuilderExtras, WidgetBuilderProps } from "../builder/WidgetBuilder";
import { useDashboards } from "../context";
import { formatPeriod } from "../format-time";
import type { Messages } from "../messages";
import { useDashboardMotion } from "../motion";
import { availableKinds } from "../tile-queries";
import { AddPanel } from "./AddPanel";
import { Browse } from "./Browse";
import { CopyLink } from "./CopyLink";
import { startFrom } from "./changes";
import { FilterLine } from "./FilterLine";
import { fitDrawn } from "./kinds";
import { narrowedTo } from "./narrowed";
import { OptionsButton } from "./OptionsPanel";
import { Question, useSentence } from "./Question";
import { Result } from "./Result";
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
	/**
	 * Charts to start from, before a question: each a chip that reads its title and opens it.
	 * None drawn without them.
	 */
	starts?: readonly Widget[];
	/**
	 * The host's own parts of the builder, as `<WidgetBuilder>` takes them: its filter editor
	 * (drawn on the filter line), its controls in Options (`extras.options`, the one place Explore
	 * draws a host's controls), for an engine that asks in its own words, the dates a new chart
	 * starts on, and what else a host sets on every builder it draws.
	 */
	builder?: Pick<
		WidgetBuilderProps,
		"filters" | "startRange" | "copyJson" | "keptLocked" | "favorites" | "onResult"
	> & { extras?: Pick<BuilderExtras, "options"> };
};

/** This page's address with the chart as its fragment. */
const hereWith = (encoded: string) =>
	`${globalThis.location.origin}${globalThis.location.pathname}${globalThis.location.search}#${encoded}`;

/** The name of one thing that did not come from the dashboard, as a person knows it. */
function leftName(left: Left, messages: Messages): string {
	if (left.kind === "pick") return messages.notCarriedPick(left.label);
	if (left.kind === "lock") return messages.notCarriedLock(left.label);
	return messages.notCarriedZone(left.zone);
}

/** The names of what did not come from the dashboard, as a person knows each. */
const leftNames = (left: readonly Left[], messages: Messages) =>
	left.map((l) => leftName(l, messages));

/** The key a tile is remembered by: a chart opened from another tile starts afresh. */
const fromKey = (from: ExploreFrom | undefined) =>
	from === undefined ? "" : `${from.dashboardId}\u0000${from.widgetId}`;

/** A chart as text, to tell one from another: none for no chart. */
const textOf = (chart: Widget | undefined) => (chart === undefined ? "" : encodeExplore(chart));

/**
 * The state shown: the host's where it keeps one, else Explore's own, opened on the host's
 * chart, and again when the host gives another (not the one Explore just gave it back): no
 * chart after one starts the page afresh, as Explore pressed again in a host's nav does. What
 * is being built and is not a chart yet is given to the host as none, and is kept when the
 * host gives none back. And how a change goes, to the host and to Explore's own.
 */
function useHeld({ state, chart, onStateChange, builder }: ExploreProps) {
	const text = textOf(chart);
	// A new question starts on the host's dates (`builder.startRange`), as a dashboard's does.
	const fresh = (from?: Widget) => emptyBuilder(from, builder?.startRange);
	const [own, setOwn] = useState(() => ({ state: fresh(chart), seen: text, gave: text }));
	if (text !== own.seen)
		setOwn({
			state: text === own.gave ? own.state : fresh(chart),
			seen: text,
			gave: own.gave,
		});
	const shown = state ?? own.state;
	const change = (changed: BuilderState) => {
		const next = apart(changed);
		const made = widgetOf(next);
		setOwn({ state: next, seen: own.seen, gave: textOf(made) });
		onStateChange?.(next, made);
	};
	return { shown, change, fresh };
}

/**
 * A state whose filter keeps what came from a dashboard narrowing it, whatever the person's own
 * parts match by (`carriedApart`): matching any of the parts never widens the chart past the
 * dashboard's filters, so it goes on reading what its tile will read once saved.
 */
function apart(state: BuilderState): BuilderState {
	const query = state.query;
	if (query?.filters === undefined) return state;
	const filters = carriedApart(query.filters);
	return filters === query.filters ? state : { ...state, query: { ...query, filters } };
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
function AddToDashboard(props: {
	widget: Widget | undefined;
	onOpen: OpenDashboard;
	primary: boolean;
}) {
	const { widget, onOpen } = props;
	const { messages } = useDashboards();
	const adding = useAdd(widget, onOpen);
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button
				ref={button}
				type="button"
				className={props.primary ? "dd-button dd-primary" : "dd-button"}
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
				followsDates={widget?.display?.keepDateRange !== true}
			/>
		</>
	);
}

/** The head's actions: Start over, Copy link, Add to dashboard where the host opens dashboards, and Save to tile where offered. */
function Actions(props: {
	widget: Widget | undefined;
	saving: Saving;
	onOpenDashboard: OpenDashboard | undefined;
	link: (encoded: string) => string;
	onStartOver: () => void;
}) {
	const { messages } = useDashboards();
	const { widget, onOpenDashboard } = props;
	const saves = props.saving.offered;
	return (
		<div className="dd-explore-actions">
			<button type="button" className="dd-button dd-quiet" onClick={props.onStartOver}>
				{messages.exploreStartOver}
			</button>
			<CopyLink widget={widget} link={props.link} />
			{onOpenDashboard === undefined ? null : (
				<AddToDashboard widget={widget} onOpen={onOpenDashboard} primary={!saves} />
			)}
			{saves ? <SaveToTile saving={props.saving} widget={widget} /> : null}
		</div>
	);
}

/** "Not carried over: …" under the head, where something did not come from the tile. */
function LeftLine({ left }: { left: readonly Left[] }) {
	const { messages } = useDashboards();
	return <p className="dd-explore-left">{messages.notCarried(leftNames(left, messages))}</p>;
}

/** Where the page is: "Explore", or the dashboard and tile it came from. */
function Crumb({ from }: { from: ExploredFrom | undefined }) {
	const { messages } = useDashboards();
	if (from === undefined) return <p className="dd-explore-crumb">{messages.explore}</p>;
	const { dashboardTitle = "", widgetTitle = "" } = from;
	if (dashboardTitle.trim() === "" || widgetTitle.trim() === "")
		return <p className="dd-explore-crumb">{messages.exploreFromSomewhere}</p>;
	return (
		<p className="dd-explore-crumb">
			{messages.exploreFrom} <b>{dashboardTitle}</b>
			{messages.exploreBetween}
			{messages.exploreFromTile(widgetTitle)}
		</p>
	);
}

/** The line under the title: what the answer is narrowed to and the dates it covers. */
function Narrowed({ b }: { b: Builder }) {
	const format = useDashboards();
	const test = useTest(b);
	// A question refused has no answer of its own: the dates held are the one before's.
	const answer = b.preview.error === undefined ? b.preview.answer : undefined;
	const said = narrowedTo(b.state, b.meta, answer, {
		condition: (c) => `${b.labelOf(c.member)} ${test(c)}`,
		period: (range, zone) => formatPeriod(range, format, zone),
		between: format.messages.exploreBetween,
	});
	// Empty, it keeps its height, so the head does not jump as the answer comes.
	return <p className="dd-explore-narrowed">{said === "" ? "\u00A0" : said}</p>;
}

/**
 * The title, typed in place: it follows the question until the person types one. Cleared, it
 * stays empty while the field has focus, so another can be typed from nothing; the question's
 * own title comes back as focus leaves an empty field.
 */
function Title({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const [cleared, setCleared] = useState(false);
	return (
		<h2 className="dd-explore-title">
			<input
				className="dd-explore-title-input"
				aria-label={messages.exploreTitle}
				maxLength={TITLE_MOST}
				value={cleared ? "" : b.state.title}
				onChange={(event) => {
					setCleared(event.target.value === "");
					b.setTitle(event.target.value);
				}}
				onBlur={() => {
					setCleared(false);
				}}
			/>
		</h2>
	);
}

/** The head: where the page is, the title or the question to ask, and the actions. */
function Head(props: { b: Builder; from: ExploredFrom | undefined; actions: ReactNode }) {
	const { messages } = useDashboards();
	const { b } = props;
	const asking = b.state.query === undefined;
	return (
		<header className="dd-explore-head">
			<div className="dd-explore-heading">
				<Crumb from={props.from} />
				{asking ? (
					<>
						<h2 className="dd-explore-title">{messages.exploreAsk}</h2>
						<p className="dd-explore-narrowed">{messages.exploreAskLine}</p>
					</>
				) : (
					<>
						<Title b={b} />
						<Narrowed b={b} />
					</>
				)}
			</div>
			{asking ? null : props.actions}
		</header>
	);
}

/** Tells the host each answer drawn, once each. */
function useResult(b: Builder, told: WidgetBuilderProps["onResult"]) {
	const latest = useRef(told);
	latest.current = told;
	const answer = b.preview.answer;
	useEffect(() => {
		if (answer !== undefined) latest.current?.(answer);
	}, [answer]);
}

/** The builder over the state the page holds; a kind that stops fitting gives way to one that does. */
function usePageBuilder(
	held: ReturnType<typeof useHeld>,
	startRange: DateRange | undefined,
): Builder {
	const { renderers } = useDashboards();
	const meta = useRef<Builder["meta"]>({ sources: [] });
	const b = useBuilder(
		undefined,
		{
			state: held.shown,
			onChange: (next) => {
				held.change(fitDrawn(meta.current, held.shown, next, availableKinds(renderers)));
			},
		},
		startRange,
	);
	meta.current = b.meta;
	return b;
}

/** The sentence card: the question, a rule, then what it is narrowed to. */
function SentenceCard({ b, host }: { b: Builder; host: ReactNode }) {
	const { question, filters } = useSentence(b);
	return (
		<section className="dd-explore-sentence">
			<Question b={b} parts={question} />
			{b.state.query === undefined ? null : <FilterLine b={b} parts={filters} host={host} />}
		</section>
	);
}

/**
 * Explore: a question asked as one sentence over its answer, to ask a new one and keep what is
 * worth keeping. "Show [Tasks] [by week] over the [last 90 days] split by [status]", each part
 * a menu, the filter on a line under it, and the answer under both. The head has the title and
 * the actions: Start over, Copy link, Add to dashboard, and Save to tile for a chart explored
 * from a tile of a dashboard the viewer may edit. It never touches the address: the host keeps
 * the state (`onStateChange`), as it keeps a dashboard's view.
 */
export function Explore(props: ExploreProps) {
	const { messages } = useDashboards();
	const { mode } = useDashboardMotion();
	const held = useHeld(props);
	const builder = props.builder ?? {};
	const b = usePageBuilder(held, builder.startRange);
	useResult(b, builder.onResult);
	return (
		<section className="dd-explore" aria-label={messages.explorePage} data-dd-motion={mode}>
			<Shared builder={builder}>
				<Page {...props} b={b} held={held} builder={builder} />
			</Shared>
		</section>
	);
}

type Host = NonNullable<ExploreProps["builder"]>;

/** What the builder's own parts read from the host: its locks, its own filter editor, its favourites. */
function Shared({ builder, children }: { builder: Host; children: ReactNode }) {
	return (
		<KeptLocked.Provider value={builder.keptLocked === true}>
			<OwnFilter.Provider value={builder.filters === undefined}>
				<FavoriteFields.Provider value={builder.favorites}>{children}</FavoriteFields.Provider>
			</OwnFilter.Provider>
		</KeptLocked.Provider>
	);
}

/** The head's actions, from where the chart came and what the host opens. */
function useActions(
	props: ExploreProps,
	held: ReturnType<typeof useHeld>,
	widget: Widget | undefined,
) {
	const { onOpenDashboard } = props;
	const arrival = useArrival(props.from, held.shown.query?.time?.range);
	const saving = useSaveToTile(arrival.from, arrival.range, onOpenDashboard ?? NOWHERE);
	const actions = (
		<Actions
			widget={widget}
			saving={{ ...saving, offered: saving.offered && onOpenDashboard !== undefined }}
			onOpenDashboard={onOpenDashboard}
			link={props.link ?? hereWith}
			onStartOver={() => {
				arrival.letGo();
				held.change(held.fresh());
			}}
		/>
	);
	return { actions, from: arrival.from };
}

/** The notes under the sentence: what the builder keeps as it is, options and calculations it took off. */
function Notes({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	return (
		<>
			<KeptNote b={b} />
			<ClearedOptions b={b} />
			{b.state.removed === undefined ? null : (
				<p className="dd-builder-note">{messages.removedCalcs(b.state.removed)}</p>
			)}
		</>
	);
}

/** The page: its head, the sentence, then the numbers to browse or the answer. */
function Page(
	props: ExploreProps & { b: Builder; held: ReturnType<typeof useHeld>; builder: Host },
) {
	const { b, held, builder } = props;
	const widget = b.widget;
	const { actions, from } = useActions(props, held, widget);
	const left = from?.left ?? [];
	const options = (
		<OptionsButton b={b} extra={builder.extras?.options?.(b)} copies={builder.copyJson !== false} />
	);
	return (
		<>
			<Head b={b} from={from} actions={actions} />
			{left.length === 0 ? null : <LeftLine left={left} />}
			<SentenceCard b={b} host={builder.filters} />
			<Notes b={b} />
			{widget === undefined ? (
				<Browse
					b={b}
					starts={props.starts ?? []}
					onStart={(w) => {
						held.change(startFrom(w, builder.startRange));
					}}
				/>
			) : (
				<Result
					b={b}
					widget={widget}
					options={options}
					favorites={builder.favorites?.members ?? []}
				/>
			)}
		</>
	);
}
