import {
	displayOf,
	isDateRange,
	sharedDisplay,
	TITLE_MOST,
	type TileAnswer,
	type TileResult,
	type Widget,
} from "@derive-to/dashboards-core";
import { memo, type ReactNode, useCallback, useContext, useId, useMemo, useState } from "react";
import { joined } from "./comparison";
import { type Components, useDashboards } from "./context";
import { EVERY_DATE, spanKey, wasRead } from "./dates-shown";
import { DrillWaiting, useTileDrill } from "./drill/host";
import { describedBy, isLine, type TileDrill } from "./drill/props";
import { ENGLISH } from "./english";
import { useTileExplore } from "./explore-action";
import { csvLines, csvOf, exportRows } from "./export/csv";
import { downloadCsv } from "./export/download";
import { formatPeriod } from "./format-time";
import { type OwnFile, OwnFileContext, TileEditingContext } from "./kinds/context";
import { viewOf } from "./kinds/made";
import type { Messages } from "./messages";
import { useDashboardMotion } from "./motion";
import { useTileNotes } from "./notes";
import { TileNotes } from "./notes/TileNotes";
import { Input } from "./primitives";
import { figuresOf, type TileRenderer } from "./renderers";
import { given } from "./renderers/props";
import { answerAsShown } from "./renderers/table-columns";
import { isTotal } from "./renderers/table-scale";
import { useRoving } from "./roving";
import { ScopeContext, SeriesSlotsContext } from "./scope";
import { seriesSlots } from "./series-slots";
import { useBoardShell } from "./shell";
import { queryProblem, Refused, rendererOf, TileState, Unrendered } from "./TileState";
import { type TileAction, TileActions } from "./tile-actions";
import { TileBoundary } from "./tile-boundary";
import { answeredWith, answersOf, asksNothing, leadOf } from "./tile-queries";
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
	const lead = leadOf(result);
	const group = { [lead]: result, ...answeredWith(result) };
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
						{name === lead ? null : `${(messages.extraRows ?? ENGLISH.extraRows)(name)} · `}
						{messages.firstRows(a.rows.filter((row) => !isTotal(row)).length)}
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

/** A kind's view draws an answer with no rows too: "none yet" is its own to say. */
const readable = (
	result: TileResult | undefined,
): result is Extract<TileResult, { rows: unknown }> =>
	result !== undefined && !("error" in result) && result.unreadable !== true;

/** What a tile is drawn from and the zone it was read in; undefined while there is nothing to draw. */
function answerFor(a: {
	made: TileRenderer | undefined;
	widget: Widget;
	widgetId: string;
	result: TileResult | undefined;
}): { answer: TileAnswer; timeZone?: string } | undefined {
	const { made, result } = a;
	if (asksNothing(made, a.widget)) return { answer: nothingRead(a.widgetId) };
	const draws = viewOf(made) === undefined ? drawable : readable;
	return draws(result) ? { answer: result, timeZone: result.receipt.calendar.timezone } : undefined;
}

/** The answer drawn: a memo of its own, so a change to the tile's buttons or badge never draws the chart again. */
const Body = memo(function Body({ widgetId, widget, result, loading, drill, fit }: BodyProps) {
	const { renderers, locale, messages, link } = useDashboards();
	const notes = useTileNotes(widgetId);
	// Outside a dashboard (one tile on a page of the host's) the tile keeps a book of its own, so
	// a filter still repaints no series of it.
	const shared = useContext(SeriesSlotsContext);
	const [own] = useState(seriesSlots);
	const slots = shared ?? own;
	const zone = useContext(BoardZoneContext);
	const shell = useBoardShell();
	const made = renderers[widget.kind];
	const problem = queryProblem(made, widget, messages);
	// A shell's tile has no queries yet: the document brings them, so it is loading, not at fault.
	if (problem !== undefined)
		return shell ? (
			<TileState result={undefined} loading empty="" />
		) : (
			<Refused message={problem} />
		);
	const read = answerFor({ made, widget, widgetId, result });
	if (read === undefined) {
		const empty = emptyText(widget, messages.noData);
		return <TileState result={result} loading={loading} empty={empty} />;
	}
	const Renderer = rendererOf(renderers, widget.kind);
	const { answer, timeZone = zone } = read;
	return Renderer === undefined ? (
		<Unrendered kind={widget.kind} />
	) : (
		<Renderer
			answer={answer}
			widget={widget}
			messages={messages}
			slots={slots}
			{...given({ locale, drill, link, fit, timeZone, notes })}
		/>
	);
});

/** The answer a renderer gets for a tile that asks for none: no rows, and nothing read. */
const nothingRead = (widgetId: string) =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what draws a tile that asks for nothing reads no receipt
	({ widgetId, rows: [], columns: [] }) as unknown as TileAnswer;

/** Whether any query of a widget reads over time buckets: its notes can then be on a span. */
const overTime = (widget: BodyProps["widget"]) =>
	Object.values(widget.queries).some((query) => query.time?.grain !== undefined);

const NOTHING_READ = nothingRead("");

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
	// The queries its widget draws beside its own (`compareQueries`) are lines of the one answer.
	const result = useMemo(() => joined(props.result), [props.result]);
	return renderers[props.widget.kind]?.drawsItself === true ? (
		<BareTile widgetId={props.widgetId} widget={props.widget} actions={props.actions} />
	) : (
		<FramedTile {...props} result={result} />
	);
});

/**
 * A widget its renderer draws (`drawsItself`): it brings its own frame, so the kit adds no card,
 * or title around it, only its notes under it, and while it is edited what moves and removes it.
 * Its host says when it is a chart over time (`display.spans`), so its notes can be on spans of
 * time too.
 */
function BareTile({ widgetId, widget, actions }: Pick<Props, "widgetId" | "widget" | "actions">) {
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
			{actions === undefined ? null : (
				<header className="dd-tile-header" data-untitled="">
					<span className="dd-tile-actions">{actions}</span>
				</header>
			)}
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
				downloadCsv(widget.title, csvOf(answerAsShown(answer, widget), messages));
			},
		},
	];
}

/** The CSV of rows a kind's view read itself: every row, read again when the file is asked for. */
function ownCsv(a: {
	title: string;
	file: OwnFile | undefined;
	messages: Messages;
	failed: (error: unknown) => void;
}): TileAction[] {
	const { file, title, messages, failed } = a;
	if (file === undefined) return [];
	const run = () => {
		const save = async () => {
			downloadCsv(title, csvLines(await file()));
		};
		save().catch(failed);
	};
	return [{ id: "csv", label: messages.csv, name: messages.csvLabel(title), disabled: false, run }];
}

type HeaderProps = Props & {
	actionList: readonly TileAction[];
	exportRows: (() => string[][]) | undefined;
};

/** The host's menus of a tile, for reading: one being edited has the kit's in their place, never two. */
function useHostMenus(): Pick<Components, "TileMenu" | "TileActionsMenu"> {
	const { components } = useDashboards();
	return useContext(TileEditingContext) === undefined ? components : {};
}

/** The host's own menu on a tile: given every action where it takes them. */
function HostMenu({ widgetId, widget, exportRows: rows, actionList }: HeaderProps) {
	const { TileMenu, TileActionsMenu } = useHostMenus();
	const menu = { widgetId, widget, ...(rows === undefined ? {} : { exportRows: rows }) };
	if (TileActionsMenu) return <TileActionsMenu {...menu} actions={actionList} />;
	return TileMenu ? <TileMenu {...menu} /> : null;
}

/** The lock on a tile that keeps its own filters. */
function KeepsFilters() {
	const { messages } = useDashboards();
	return (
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
	);
}

/** A tile's title typed where it stands. One its kind needs a title for keeps the last it had. */
function TitleField({ widget, onTitle }: { widget: Widget; onTitle: (title: string) => void }) {
	const { messages, renderers } = useDashboards();
	const [typed, setTyped] = useState(widget.title);
	// Undo changes it too: what is typed shows until the title is another one.
	const [known, setKnown] = useState(widget.title);
	if (widget.title !== known) {
		setKnown(widget.title);
		if (widget.title !== typed.trim()) setTyped(widget.title);
	}
	const kind = viewOf(renderers[widget.kind])?.kind;
	return (
		<Input
			className="dd-tile-title dd-tile-title-input"
			aria-label={messages.widgetTitle}
			placeholder={messages.untitledWidget}
			maxLength={TITLE_MOST}
			value={typed}
			onChange={(event) => {
				const { value } = event.target;
				setTyped(value);
				const title = value.trim();
				if (title !== "" || kind?.title === "optional") onTitle(title);
			}}
		/>
	);
}

/** What a tile is called: words to read, or a field while the person edits it in place. */
function TileTitle(props: { widget: Widget; retitle: ((title: string) => void) | undefined }) {
	const { widget, retitle } = props;
	// Under the board's own title a tile's is the third level; under the host's page title, the second.
	const Title = useContext(BoardHeadedContext) ? "h3" : "h2";
	if (retitle !== undefined) return <TitleField widget={widget} onTitle={retitle} />;
	if (widget.title === "") return null;
	return (
		<Title className="dd-tile-title" title={widget.title} tabIndex={-1}>
			{widget.title}
		</Title>
	);
}

/**
 * A framed tile's title, its mark, its actions (its own, the page's, the host's menu) and the line
 * under its title.
 */
function TileHeader(props: HeaderProps) {
	const { components } = useDashboards();
	const { TileActionsMenu } = useHostMenus();
	const { TileMark } = components;
	const { widget } = props;
	const editing = useContext(TileEditingContext);
	const retitle = editing?.active === true ? editing.retitle : undefined;
	const untitled = widget.title === "" && retitle === undefined;
	return (
		<>
			<header className="dd-tile-header" {...(untitled ? { "data-untitled": "" } : {})}>
				<TileTitle widget={widget} retitle={retitle} />
				{props.badge}
				{widget.display?.keepFilters === true ? <KeepsFilters /> : null}
				{TileMark ? <TileMark widgetId={props.widgetId} widget={widget} /> : null}
				<span className="dd-tile-actions" data-roving-actions="">
					<TileActions
						widget={widget}
						actions={props.actionList}
						hosted={TileActionsMenu !== undefined}
					/>
					{props.actions}
					<HostMenu {...props} />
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
	{ drill, file }: { drill: ReturnType<typeof useTileDrill>; file: OwnFile | undefined },
) {
	const { messages, csv, onError } = useDashboards();
	const { widgetId, widget } = props;
	const explore = useTileExplore(props.widgetId, props.widget);
	// A file of the answer is for a reader: a tile being edited has its editor's buttons instead.
	const editing = useContext(TileEditingContext) !== undefined;
	const saves = csv && !editing;
	// An answer to the picks before is not saved as if it were to these.
	const earlier = useContext(NotUpdatedContext).has(props.widgetId);
	const own =
		opened === undefined
			? ownCsv({
					title: widget.title,
					file: saves ? file : undefined,
					messages,
					failed: (error) => {
						onError?.({ error, widgetId, kind: widget.kind, componentStack: undefined });
					},
				})
			: rowsAndCsv({
					widget: props.widget,
					answer: opened,
					drill,
					reading: props.loading || earlier,
					csv: saves,
					messages,
				});
	const saved = own.some((action) => action.id === "csv" && !action.disabled);
	return {
		actions: explore === undefined ? own : [...own, explore],
		saved:
			saved && opened !== undefined
				? () => exportRows(answerAsShown(opened, props.widget), messages)
				: undefined,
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
	// Rows a kind's view read itself, which it offers here as a file.
	const [file, setFile] = useState<{ read: OwnFile }>();
	const offer = useCallback((read: OwnFile | undefined) => {
		setFile(read === undefined ? undefined : { read });
	}, []);
	const { actions, saved } = useTileActions(props, opened, { drill, file: file?.read });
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
			<OwnFileContext.Provider value={offer}>
				<TileBody
					widgetId={props.widgetId}
					widget={props.widget}
					result={props.result}
					loading={props.result === undefined && props.loading}
					// A number with no value has nothing behind it to open.
					drill={opened === undefined ? undefined : drill}
					fit={props.fit}
				/>
			</OwnFileContext.Provider>
			<Notes {...props} stale={notUpdated} />
			<TileNotes
				widgetId={props.widgetId}
				spans={overTime(props.widget)}
				{...answerTimes(props.result)}
			/>
		</section>
	);
}
