import {
	displayOf,
	isDateRange,
	sharedDisplay,
	type TileAnswer,
	type TileResult,
	type Widget,
} from "@derive-to/dashboards-core";
import { memo, type ReactNode, useContext, useId, useMemo, useState } from "react";
import { useDashboards } from "./context";
import { EVERY_DATE, spanKey, wasRead } from "./dates-shown";
import { DrillWaiting, useTileDrill } from "./drill/host";
import { describedBy, isLine, type TileDrill } from "./drill/props";
import { ENGLISH } from "./english";
import { useTileExplore } from "./explore-action";
import { csvOf, exportRows } from "./export/csv";
import { downloadCsv } from "./export/download";
import { formatPeriod } from "./format-time";
import type { Messages } from "./messages";
import { useDashboardMotion } from "./motion";
import { useTileNotes } from "./notes";
import { TileNotes } from "./notes/TileNotes";
import { figuresOf } from "./renderers";
import { useRoving } from "./roving";
import { ScopeContext, SeriesSlotsContext } from "./scope";
import { seriesSlots } from "./series-slots";
import { queryProblem, Refused, rendererOf, TileState, Unrendered } from "./TileState";
import { type TileAction, TileActions } from "./tile-actions";
import { TileBoundary } from "./tile-boundary";
import { answersOf } from "./tile-queries";
import {
	BoardHeadedContext,
	BoardZoneContext,
	NoneUpdatedContext,
	NotUpdatedContext,
} from "./useTiles";

type Props = {
	widgetId: string;
	widget: Widget;
	result: TileResult | undefined;
	/** Its answer for these filters has not come: it is busy, and acts on no old answer. */
	loading: boolean;
	/** A request asks for its answer now: it shows the moving line. Without it, while loading. */
	asking?: boolean;
	/** Control labels by id, to say which filters do not apply to this tile. */
	controlLabels?: ReadonlyMap<string, string>;
	/** Buttons beside the title, such as Edit and Remove while the dashboard is a draft. */
	actions?: ReactNode;
	/** What changed about it, beside its title: New, Edited, Moved, or a preview's mark. */
	badge?: ReactNode;
	/** The span most tiles cover (`spanKey`), said once for the dashboard, not on each tile. */
	sharedSpan?: string | undefined;
	/** Whether the tile is as tall as what it holds: on a dashboard, read or edited. */
	fit?: boolean | undefined;
};

/**
 * Notes under a tile: a viewer's filter that could not apply, or an answer cut at the row cap.
 * A tile not updated (`stale`) does not say which filters did not reach it: that is of the
 * picks its answer was made for, and the note above it says the answer is not for these.
 */
function Notes({ result, controlLabels, stale }: Props & { stale: boolean }) {
	const { messages } = useDashboards();
	if (result === undefined || "error" in result) return null;
	const group = { main: result, ...answersOf(result) };
	const dropped = stale
		? []
		: [...new Set(Object.values(group).flatMap((a) => a.receipt.coverage.dropped))].map(
				(id) => controlLabels?.get(id) ?? id,
			);
	return (
		<>
			{dropped.length === 0 ? null : (
				<p className="dd-tile-note">{messages.notFilteredBy(dropped)}</p>
			)}
			{Object.entries(group).map(([name, a]) =>
				a.status === "truncated" ? (
					<p key={name} className="dd-tile-note">
						{name === "main" ? null : `${(messages.extraRows ?? ENGLISH.extraRows)(name)} · `}
						{messages.firstRows(a.rows.length)}
					</p>
				) : null,
			)}
			{result.drill?.reason === undefined ? null : (
				<p className="dd-tile-note">{messages.drillCut}</p>
			)}
		</>
	);
}

type BodyProps = {
	/** The widget's id in the dashboard, which `onError` names a tile that threw by. */
	widgetId: string;
	widget: Widget;
	result: TileResult | undefined;
	loading: boolean;
	drill: TileDrill | undefined;
	/** Whether the tile is as tall as what it holds (`TileRendererProps.fit`). */
	fit?: boolean | undefined;
};

/** Whether an answer has rows to draw. */
const drawable = (
	result: TileResult | undefined,
): result is Extract<TileResult, { rows: unknown }> =>
	result !== undefined &&
	!("error" in result) &&
	result.unreadable !== true &&
	result.rows.length > 0;

/**
 * Whether an answer's rows are worth opening: any rows, and a value among its lines to stand
 * behind (a number with no value, or a chart with none or only zeros in its range, has nothing
 * to list or to save). An answer with no lines (a list of values) opens on its rows alone.
 */
const opensRows = (
	result: TileResult | undefined,
): result is Extract<TileResult, { rows: unknown }> =>
	drawable(result) &&
	(!result.columns.some(isLine) ||
		result.rows.some((row) =>
			row.some((cell, i) => cell !== null && cell !== 0 && isLineAt(result, i)),
		));

const isLineAt = (result: Extract<TileResult, { rows: unknown }>, i: number) => {
	const column = result.columns[i];
	return column !== undefined && isLine(column);
};

/**
 * Whether a tile lists its records in place (`display.records` on a list): its body is the
 * records, so it has no Rows to open and no CSV of the count it reads them through.
 */
const listsRecords = (widget: Widget) =>
	widget.kind === "list" && displayOf("list", widget.display).records === true;

/** The number tile's Rows button follows its headline when the answer has several lines. */
function rowsEntry(widget: Widget, answer: TileResult | undefined) {
	if (widget.kind !== "number" || !drawable(answer) || answer.columns.filter(isLine).length < 2)
		return;
	const { index } = figuresOf({ widget, answer });
	return answer.columns[index]?.id;
}

const emptyText = (widget: Widget, fallback: string) =>
	sharedDisplay(widget.display).empty ?? fallback;

/** The answer drawn: a memo of its own, so a change to the tile's buttons or badge never draws the chart again. */
const Body = memo(function Body({ widgetId, widget, result, loading, drill, fit }: BodyProps) {
	const { renderers, locale, messages, link } = useDashboards();
	const notes = useTileNotes(widgetId);
	// Outside a dashboard (one tile on a page of the host's) the tile keeps a book of its own, so
	// a filter still repaints no series of it.
	const shared = useContext(SeriesSlotsContext);
	const [own] = useState(seriesSlots);
	const slots = shared ?? own;
	const problem = queryProblem(renderers[widget.kind], widget, messages);
	if (problem !== undefined) return <Refused message={problem} />;
	if (!drawable(result)) {
		const empty = emptyText(widget, messages.noData);
		return <TileState result={result} loading={loading} empty={empty} />;
	}
	const Renderer = rendererOf(renderers, widget.kind);
	return Renderer === undefined ? (
		<Unrendered kind={widget.kind} />
	) : (
		<Renderer
			answer={result}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
			{...(drill === undefined ? {} : { drill })}
			{...(link === undefined ? {} : { link })}
			{...(fit === true ? { fit } : {})}
			timeZone={result.receipt.calendar.timezone}
			slots={slots}
			{...(notes === undefined ? {} : { notes })}
		/>
	);
});

/** The answer a self-drawn tile's renderer gets: no rows, and nothing read. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a self-drawn renderer reads no answer
const NOTHING_READ = { widgetId: "", rows: [], columns: [] } as unknown as TileAnswer;

/** Whether any query of a widget reads over time buckets: its notes can then be on a span. */
const overTime = (widget: BodyProps["widget"]) =>
	Object.values(widget.queries).some((query) => query.time?.grain !== undefined);

/** A widget whose renderer draws it from the widget alone (`drawsItself`). */
function SelfDrawn({ widget }: { widget: BodyProps["widget"] }) {
	const { renderers, locale, messages, link } = useDashboards();
	const Renderer = rendererOf(renderers, widget.kind);
	if (Renderer === undefined) return <Unrendered kind={widget.kind} />;
	return (
		<Renderer
			answer={NOTHING_READ}
			widget={widget}
			messages={messages}
			{...(locale === undefined ? {} : { locale })}
			{...(link === undefined ? {} : { link })}
		/>
	);
}

/**
 * A tile's body: its answer or its state. What draws the answer may throw (a host's renderer
 * refusing an answer of another shape): the tile then says why in its error state, and the
 * dashboard goes on; it tries again when its answer, its widget or the renderers change.
 */
function TileBody(props: BodyProps) {
	const { renderers, onError, messages } = useDashboards();
	return (
		<div className="dd-tile-body">
			<TileBoundary
				of={[props.result, props.widget, renderers]}
				said={messages.tileFailed}
				tile={{ widgetId: props.widgetId, kind: props.widget.kind }}
				told={onError}
			>
				<Body {...props} />
			</TileBoundary>
		</div>
	);
}

/** Whether the viewer has picked dates on this dashboard: some pick of theirs is a range of them. */
function useDatesPicked(): boolean {
	const picks = useContext(ScopeContext)?.picks ?? {};
	return Object.values(picks).some((pick) => isDateRange(pick));
}

/**
 * The time a tile's answer covers, as it read it ("Oct 15 to Nov 14"), so a reader knows its
 * window. A tile covering the span most tiles do leaves it to the dashboard, which says it once.
 * A tile that reads every date says "All time" wherever a reader would take it to cover other
 * dates: once the viewer picks some, so a tile their pick does not move is not taken for one
 * that is broken, and wherever the dashboard says dates of its own (`shared`). A tile that read
 * nothing (one the viewer may not see) says nothing of dates.
 */
export function Span({ result, shared }: { result: Props["result"]; shared?: string | undefined }) {
	const format = useDashboards();
	const picked = useDatesPicked();
	if (result === undefined || !wasRead(result)) return null;
	const range = result.receipt.range;
	// Where the dashboard says it shows all time (`EVERY_DATE`), that is said once, there.
	if (range === undefined)
		return picked || (shared !== undefined && shared !== EVERY_DATE) ? (
			<p className="dd-tile-span">{format.messages.tileAllTime}</p>
		) : null;
	if (shared !== undefined && spanKey(result) === shared) return null;
	const zone = result.receipt.calendar.timezone;
	return <p className="dd-tile-span">{formatPeriod(range, format, zone)}</p>;
}

/**
 * One widget: its title, then its answer, a refusal, or an empty state; and the rows behind it
 * on request (Rows opens its drill on Items). It draws again only when one of its props changes.
 */
export const Tile = memo(function Tile(props: Props) {
	const { renderers } = useDashboards();
	return renderers[props.widget.kind]?.drawsItself === true ? (
		<BareTile widgetId={props.widgetId} widget={props.widget} />
	) : (
		<FramedTile {...props} />
	);
});

/**
 * A widget its renderer draws (`drawsItself`): it brings its own frame, so the kit adds no card,
 * title or actions around it, only its notes under it. Its host says when it is a chart over time
 * (`display.spans`), so its notes can be on spans of time too.
 */
function BareTile({ widgetId, widget }: Pick<Props, "widgetId" | "widget">) {
	const { messages, renderers, onError } = useDashboards();
	const { mode } = useDashboardMotion();
	const zone = useContext(BoardZoneContext);
	return (
		<section
			className="dd-tile"
			data-dd-motion={mode}
			data-bare=""
			data-kind={widget.kind}
			data-widget={widgetId}
		>
			<div className="dd-bare-body">
				<TileBoundary
					of={[widget, renderers]}
					said={messages.tileFailed}
					tile={{ widgetId, kind: widget.kind }}
					told={onError}
				>
					<SelfDrawn widget={widget} />
				</TileBoundary>
			</div>
			<TileNotes
				widgetId={widgetId}
				spans={widget.display?.["spans"] === true}
				{...(zone === undefined ? {} : { timeZone: zone })}
			/>
		</section>
	);
}

/** A tile's Rows (where it drills) and CSV: offered only for an answer with a value to open. */
function rowsAndCsv(a: {
	widget: Widget;
	answer: Extract<TileResult, { rows: unknown }>;
	drill: TileDrill | undefined;
	/** The answer to these picks is not in yet: the earlier one shown is not saved as a file. */
	reading: boolean;
	csv: boolean;
	messages: Messages;
}): TileAction[] {
	const { drill, widget, answer, messages } = a;
	if (listsRecords(widget)) return [];
	const rows: TileAction[] =
		drill === undefined
			? []
			: [
					{
						id: "rows",
						label: messages.rows,
						name: messages.rowsBehind(widget.title),
						disabled: false,
						run: () => {
							drill.openAll(rowsEntry(widget, answer));
						},
					},
				];
	if (!a.csv) return rows;
	const grouped = answersOf(answer) !== undefined;
	const label = grouped ? (messages.mainCsv ?? ENGLISH.mainCsv) : messages.csv;
	return [
		...rows,
		{
			id: "csv",
			label,
			name: grouped ? `${widget.title} · ${label}` : messages.csvLabel(widget.title),
			disabled: a.reading,
			run: () => {
				downloadCsv(widget.title, csvOf(answer, messages));
			},
		},
	];
}

/**
 * A framed tile's title, its mark, its actions (its own, the page's, the host's menu) and the line
 * under its title.
 */
function TileHeader(
	props: Props & {
		actionList: readonly TileAction[];
		exportRows: (() => string[][]) | undefined;
	},
) {
	const { components, messages } = useDashboards();
	const { TileMenu, TileActionsMenu, TileMark } = components;
	const menu = {
		widgetId: props.widgetId,
		widget: props.widget,
		...(props.exportRows === undefined ? {} : { exportRows: props.exportRows }),
	};
	const { widget } = props;
	// Under the board's own title a tile's is the third level; under the host's page title, the second.
	const Title = useContext(BoardHeadedContext) ? "h3" : "h2";
	return (
		<>
			<header className="dd-tile-header">
				<Title className="dd-tile-title" title={widget.title} tabIndex={-1}>
					{widget.title}
				</Title>
				{props.badge}
				{widget.display?.keepFilters === true ? (
					<span
						className="dd-tile-keeps"
						role="img"
						aria-label={messages.tileKeepsFilters}
						title={messages.tileKeepsFilters}
					>
						<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
							<path
								fill="currentColor"
								d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z"
							/>
						</svg>
					</span>
				) : null}
				{TileMark ? <TileMark widgetId={props.widgetId} widget={widget} /> : null}
				<span className="dd-tile-actions" data-roving-actions="">
					<TileActions
						widget={widget}
						actions={props.actionList}
						hosted={TileActionsMenu !== undefined}
					/>
					{props.actions}
					{TileActionsMenu ? (
						<TileActionsMenu {...menu} actions={props.actionList} />
					) : TileMenu ? (
						<TileMenu {...menu} />
					) : null}
				</span>
			</header>
			{(widget.description ?? "") === "" ? null : (
				<p className="dd-tile-description">{widget.description}</p>
			)}
		</>
	);
}

/** The zone an answer was read in and the span it read: where a tile's span notes start. */
function answerTimes(result: TileResult | undefined) {
	if (result === undefined || "error" in result) return {};
	const { calendar, range } = result.receipt;
	return range === undefined
		? { timeZone: calendar.timezone }
		: { timeZone: calendar.timezone, range };
}

/**
 * A tile's busy marks: busy while its answer for these filters has not come (or a drill waits
 * for one), and the moving line only while a request asks for it.
 */
const busyMarks = (loading: boolean, asking: boolean | undefined, waiting: boolean) => ({
	"aria-busy": loading || waiting,
	...((asking ?? loading) || waiting ? { "data-asking": "" } : {}),
	...(waiting ? { "data-drill-waiting": "" } : {}),
});

/** What a reader can do with a tile, in order, and the rows its CSV file holds where it offers one. */
function useTileActions(
	props: Props,
	opened: Extract<TileResult, { rows: unknown }> | undefined,
	drill: ReturnType<typeof useTileDrill>,
) {
	const { messages, csv } = useDashboards();
	const explore = useTileExplore(props.widgetId, props.widget);
	// An answer to the picks before is not saved as if it were to these.
	const earlier = useContext(NotUpdatedContext).has(props.widgetId);
	const own =
		opened === undefined
			? []
			: rowsAndCsv({
					widget: props.widget,
					answer: opened,
					drill,
					reading: props.loading || earlier,
					csv,
					messages,
				});
	const saves = own.some((action) => action.id === "csv" && !action.disabled);
	return {
		actions: explore === undefined ? own : [...own, explore],
		saved: saves && opened !== undefined ? () => exportRows(opened, messages) : undefined,
	};
}

/** Whether a widget asks for one value and nothing beside it: no second entry, no period before. */
function asksOne({ queries: { main } }: Widget) {
	if (main === undefined || main.time?.compare !== undefined) return false;
	return main.measures.length + (main.calc?.length ?? 0) === 1;
}

function FramedTile(props: Props) {
	const { mode } = useDashboardMotion();
	const { messages } = useDashboards();
	const own = useTileDrill(props.widgetId, props.result);
	// A click on it waits for the server's answer: busy until the drill opens.
	const waiting = useContext(DrillWaiting).has(props.widgetId);
	// Its answer is to the filters picked before: the one for these did not come, the viewer
	// being signed out or the request having failed.
	const stale = useContext(NotUpdatedContext).get(props.widgetId);
	const notUpdated = stale !== undefined;
	const saidOnce = useContext(NoneUpdatedContext);
	// Each mark is read with the note, so a value reached by Tab is not heard as the answer to these.
	const noteId = useId();
	const drill = useMemo(
		() => (own === undefined || !notUpdated ? own : describedBy(own, noteId)),
		[own, notUpdated, noteId],
	);
	// Its marks, then its Rows and CSV, are one tab stop with arrow keys between them.
	const roving = useRoving<HTMLElement>();
	// What it stands for opens only when it has a value: Rows, CSV and its marks.
	const opened = opensRows(props.result) ? props.result : undefined;
	const { actions, saved } = useTileActions(props, opened, drill);
	return (
		<section
			{...roving}
			className="dd-tile"
			data-dd-motion={mode}
			{...busyMarks(props.loading, props.asking, waiting)}
			data-kind={props.widget.kind}
			data-widget={props.widgetId}
			{...(asksOne(props.widget) ? { "data-alone": "" } : {})}
			{...(notUpdated ? { "data-not-updated": "" } : {})}
		>
			<TileHeader {...props} actionList={actions} exportRows={saved} />
			<Span result={props.result} shared={props.sharedSpan} />
			{notUpdated ? (
				<p id={noteId} className={`dd-tile-note dd-not-updated${saidOnce ? " dd-sr-only" : ""}`}>
					{stale === "signedOut" ? messages.tileNotUpdated : messages.tileNotUpdatedYet}
				</p>
			) : null}
			<TileBody
				widgetId={props.widgetId}
				widget={props.widget}
				result={props.result}
				loading={props.result === undefined && props.loading}
				// A number with no value has nothing behind it to open.
				drill={opened === undefined ? undefined : drill}
				fit={props.fit}
			/>
			<Notes {...props} stale={notUpdated} />
			<TileNotes
				widgetId={props.widgetId}
				spans={overTime(props.widget)}
				{...answerTimes(props.result)}
			/>
		</section>
	);
}
