import type { DrillCrumb, DrillSummary, ResolvedRange } from "@derive-to/dashboards-core";
import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from "react";
import { bucketName } from "../bucket-name";
import { useDashboards } from "../context";
import { formatCell, formatInstant, formatInstantAt } from "../format";
import { formatFull, formatHeadline } from "../headline";
import { ShareButton } from "../Share";
import { Beside } from "./Beside";
import { countOf, countText } from "./counts";
import type { Siblings } from "./modal-context";
import { Notes, valueColumn } from "./Notes";
import { ENGLISH_DRILL } from "./words";

type Format = ReturnType<typeof useDashboards>;

/** A number of rows in words: "36 orders" with the source's noun, else "36 rows". */
function rowsText(count: DrillSummary["itemCount"], summary: DrillSummary, format: Format) {
	if (count === undefined) return count;
	const text = countText(count, format);
	const noun = summary.noun;
	if (noun === undefined) return format.messages.drillRows(text);
	return `${text} ${countOf(count) === 1 ? noun.one : noun.other}`;
}

/** Whether the line is the row count itself (a count of its rows), so the header says it once. */
const sameCount = (summary: DrillSummary) =>
	summary.counted === true &&
	summary.itemCount !== undefined &&
	JSON.stringify(summary.itemCount) === JSON.stringify(summary.value);

/** The source's noun alone, for a count that is its rows: "orders". */
function nounOnly(summary: DrillSummary, format: Format): string {
	const n = countOf(summary.value);
	if (summary.noun === undefined) return format.messages.drillNoun(n);
	return n === 1 ? summary.noun.one : summary.noun.other;
}

/** Back, drawn as an arrow that points the way the text reads from. */
const BACK = (
	<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
		<path
			d="M7.5 3.5 3 8l4.5 4.5M3.5 8h9.5"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		/>
	</svg>
);
const CLOSE = (
	<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
		<path d="m3.5 3.5 9 9m0-9-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
	</svg>
);

/**
 * The panel's head, one row: Back, then the tile's title where the panel stands alone (in the
 * dashboard's modal the tile itself is beside it, title and all), then Share and Close. The
 * title goes back to the whole tile when the drill is of a part of it. Where the row begins
 * with neither, it begins with what it is given (`children`): the line that names the step's
 * field, which then needs no row of its own.
 */
export function DrillHead(props: {
	children?: ReactNode;
	/** The tile's title; left out where the tile itself is in view. */
	title?: string | undefined;
	onRoot?: (() => void) | undefined;
	onBack?: (() => void) | undefined;
	/** Makes the link to this drill, where the dashboard's own Share is behind the panel. */
	share?: (() => string) | undefined;
	onClose: () => void;
}) {
	const { messages } = useDashboards();
	return (
		<header className="dd-panel-head dd-drill-head">
			{props.onBack === undefined ? null : (
				<button
					type="button"
					className="dd-drill-icon dd-direction"
					aria-label={messages.drillBack}
					title={messages.drillBack}
					onClick={props.onBack}
				>
					{BACK}
				</button>
			)}
			{props.title === undefined ? null : props.onRoot === undefined ? (
				<p className="dd-drill-source">{props.title}</p>
			) : (
				<button type="button" className="dd-drill-source dd-drill-root" onClick={props.onRoot}>
					{messages.drillRoot(props.title)}
				</button>
			)}
			{props.children}
			{props.share === undefined ? null : (
				<span className="dd-drill-link">
					<ShareButton link={props.share} />
				</span>
			)}
			<button
				type="button"
				className="dd-drill-icon dd-drill-close"
				aria-label={messages.close}
				title={messages.close}
				aria-keyshortcuts="Escape"
				onClick={props.onClose}
			>
				{CLOSE}
			</button>
		</header>
	);
}

/** A step that is not one value: Other, the whole tile, or a search. */
function markedText(c: DrillCrumb, messages: Format["messages"]): string | undefined {
	if (c.kind === "other") return messages.drillOtherOf(c.label);
	if (c.kind === "total") return c.previous === true ? messages.drillPeriodBefore : messages.total;
	if (c.kind === "search")
		return `"${typeof c.value === "string" ? c.value : JSON.stringify(c.value)}"`;
	return undefined;
}

/**
 * One field of a step over several: its value as that field reads. A text names itself
 * ("Discount"); a number or a yes or no beside other fields' values does not ("1"), so it says
 * its field ("Pause months: 1").
 */
function partText(part: DrillCrumb, format: Format, timeZone: string | undefined): string {
	const text = crumbText(part, format, timeZone);
	const bare = part.kind === "group" || part.kind === undefined;
	return bare && isFigure(part.value) ? `${part.label}: ${text}` : text;
}

/** A text that is a number as a driver writes one: digits, a sign, a decimal point. */
const DIGITS = /^-?\d+(?:\.\d+)?$/u;

/**
 * Whether a value reads as nothing alone beside other fields' values: a number, however it was
 * sent (a number, an exact amount, the text of one), or a yes or no.
 */
function isFigure(value: DrillCrumb["value"]): boolean {
	if (typeof value === "number" || typeof value === "boolean") return true;
	if (typeof value === "string") return DIGITS.test(value);
	return value !== null && "v" in value;
}

/** One breadcrumb's text: a time point at its grain in the dashboard's zone, Other of its field, a missing value by its field. */
export function crumbText(c: DrillCrumb, format: Format, timeZone: string | undefined): string {
	const { messages } = format;
	if (c.parts !== undefined)
		return c.parts
			.filter((p) => p.kind !== "search")
			.map((p) => partText(p, format, timeZone))
			.join(" · ");
	const marked = markedText(c, messages);
	if (marked !== undefined) return marked;
	// No value, or an empty text: named by its field, as the row it was opened from names it.
	if (c.value === null || c.value === "") return messages.drillNone(c.label);
	if (typeof c.value === "string" && (c.kind === "time" || c.instant === true))
		return whenText({ ...c, value: c.value }, format, timeZone);
	return formatCell(c.value, {}, format);
}

/**
 * A step that is a time: a period at its grain ("Week of Nov 9"), or one moment as a date and
 * time. Its day is cut in the answer's zone, which is not known until the answer comes: until
 * then the step is named by its field, never by a day read in the reader's own zone.
 */
function whenText(
	c: DrillCrumb & { value: string },
	format: Format,
	timeZone: string | undefined,
): string {
	const { locale, messages } = format;
	if (timeZone === undefined) return c.label;
	if (c.kind !== "time") return formatInstant(c.value, locale, timeZone);
	const date = formatInstantAt(c.value, c.grain ?? "day", locale, timeZone);
	return bucketName(c.grain === "week" ? messages.drillWeekOf(date) : date, c.bucket, messages);
}

/** A step's field, where it has one of its own to say: a total, an Other and a search say theirs in their name. */
const fieldOf = (c: DrillCrumb, messages: Format["messages"]): string | undefined =>
	c.kind === "total" ? messages.total : c.kind === "search" || c.label === "" ? undefined : c.label;

/**
 * The steps taken before this one, each going back to it: its field, its value, and how much
 * it held where that is known (a step the reader came through; a link opened deeper has none).
 * The whole tile is not a step: the tile is there to see.
 */
export function Steps(props: {
	path: readonly DrillCrumb[];
	timeZone: string | undefined;
	/** How much the step `steps` deep held, as its header wrote it. */
	countAt: (steps: number) => string | undefined;
	onGoTo: (steps: number) => void;
}) {
	const format = useDashboards();
	const before = props.path
		.map((crumb, i) => ({ crumb, steps: i + 1 }))
		.slice(0, -1)
		.filter(({ crumb }) => crumb.kind !== "total");
	if (before.length === 0) return null;
	return (
		<nav className="dd-drill-steps" aria-label={format.messages.drillTitle}>
			<ol>
				{before.map(({ crumb, steps }) => {
					const field = fieldOf(crumb, format.messages);
					const count = props.countAt(steps);
					return (
						<li key={`${crumb.label}-${String(steps)}`}>
							<button
								type="button"
								onClick={() => {
									props.onGoTo(steps);
								}}
							>
								<span className="dd-drill-step-name">
									{field === undefined ? null : <small>{field} </small>}
									{crumbText(crumb, format, props.timeZone)}
								</span>
								{count === undefined ? null : <span className="dd-drill-step-count">{count}</span>}
							</button>
						</li>
					);
				})}
			</ol>
		</nav>
	);
}

/** What a step is named by: its field and its value; nothing for the whole tile's own step, which the tile's title names. */
function namedBy(crumb: DrillCrumb | undefined, format: Format, timeZone: string | undefined) {
	if (crumb === undefined || (crumb.kind === "total" && crumb.previous !== true)) return;
	return { field: fieldOf(crumb, format.messages), name: crumbText(crumb, format, timeZone) };
}

/** Whether focus is on the buttons that step along the marks: a reader using them stays on them. */
const onBeside = () => document.activeElement?.closest(".dd-drill-beside") instanceof Element;

/**
 * The heading takes focus whenever the step changes, and again when its answer has come, so a
 * keyboard and a screen reader land on what was opened.
 */
function useHeadingFocus(step: string, waiting: boolean) {
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		if (waiting || step === "" || onBeside()) return;
		heading.current?.focus({ preventScroll: true });
	}, [step, waiting]);
	return heading;
}

/**
 * The field a step is a value of. The marks beside a mark are of its field, so while the next
 * one is on its way the field stays as it was, the count and its buttons with it, and they
 * can be pressed again.
 */
function useField(named: string | undefined, waiting: boolean, siblings: Siblings | undefined) {
	const last = useRef(named);
	if (!waiting) last.current = named;
	return waiting && siblings !== undefined ? last.current : named;
}

/** What names a step: its last crumb, the tile it is of, and the marks beside it. */
export type StepNaming = {
	/** The step: its last crumb; absent while the answer is on its way. */
	crumb: DrillCrumb | undefined;
	/** The tile's title, which names the whole tile's own step. */
	title: string;
	timeZone: string | undefined;
	/** The answer is on its way: the name's place is held. */
	waiting: boolean;
	/** The marks beside this step's, where it is one of its tile's: which this is, and the way along them. */
	siblings: Siblings | undefined;
};

/** A step's field and its name, as its line and its heading say them. */
export function useStepName(a: StepNaming) {
	const format = useDashboards();
	const said = namedBy(a.crumb, format, a.timeZone);
	return {
		field: useField(said?.field, a.waiting, a.siblings),
		name: said?.name ?? a.title,
	};
}

/**
 * The field's line: the field a step is a value of, and at its end the marks beside this
 * one, "2 of 8" between the two ways along them. Nothing for a step with no field to name
 * (the whole tile's own).
 */
export function FieldLine(props: { field: string | undefined; siblings: Siblings | undefined }) {
	if (props.field === undefined) return null;
	return (
		<div className="dd-drill-over">
			<p className="dd-drill-field">{props.field}</p>
			{props.siblings === undefined ? null : <Beside siblings={props.siblings} />}
		</div>
	);
}

/**
 * What the drill is of, large. It is the panel's heading, and takes focus whenever the step
 * changes, so a keyboard and a screen reader land on what was opened. The field's line is
 * over it (`over`) unless the panel's head carries it.
 */
export function Title(props: {
	name: string;
	/** A key that changes with the step. */
	step: string;
	/** The answer is on its way: the name's place is held. */
	waiting: boolean;
	over?: ReactNode;
}) {
	const heading = useHeadingFocus(props.step, props.waiting);
	return (
		<div className="dd-drill-name">
			{props.over}
			{props.waiting ? (
				<div className="dd-drill-pending" />
			) : (
				<h3 ref={heading} tabIndex={-1} className="dd-drill-title">
					{props.name}
				</h3>
			)}
		</div>
	);
}

/** "396 tasks with Hours (57 without)", or the rows alone. */
function rowsLine(summary: DrillSummary, format: Format): string | undefined {
	const rows = rowsText(summary.itemCount, summary, format);
	if (rows === undefined || summary.operand === undefined) return rows;
	const without =
		summary.rows === undefined ? undefined : countOf(summary.rows) - countOf(summary.itemCount);
	const missing =
		without === undefined || without <= 0
			? undefined
			: formatCell(without, { type: "int" }, format);
	return format.messages.drillWith(rows, summary.operand, missing);
}

/** The share as one sentence, for a screen reader: "58% of this chart's total of 3,654". */
function shareText(summary: DrillSummary, parent: string | undefined, format: Format) {
	const share = summary.share;
	if (share === undefined) return null;
	const percent = formatCell(share.value, { format: "percent", fraction: true }, format);
	const { messages } = format;
	if (share.of === "tile") {
		const total = share.total;
		if (total !== undefined && messages.drillShareOfChart !== undefined)
			return messages.drillShareOfChart(percent, formatFull(total, valueColumn(summary), format));
	}
	const metric = summary.column?.label;
	const tile = metric === undefined ? undefined : messages.drillMetricTotal?.(metric);
	return messages.drillShare(percent, share.of === "parent" ? parent : tile);
}

/** The whole a share is of, by name: the step before, or the tile's total for its metric. */
function wholeName(
	summary: DrillSummary,
	parent: string | undefined,
	messages: Format["messages"],
) {
	if (summary.share?.of === "parent") return parent;
	const metric = summary.column?.label;
	return metric === undefined ? undefined : messages.drillMetricTotal?.(metric);
}

/**
 * What the share is a share of, as the words after its percent say it: "of 3,654 in this chart",
 * "of Canceled". The chart's total stands beside the large value, so it is written in that
 * value's places: "$77,643" is "of $1,473,058", not of an amount to the cent.
 */
function wholeText(summary: DrillSummary, parent: string | undefined, format: Format) {
	const { messages } = format;
	const total = summary.share?.of === "tile" ? summary.share.total : undefined;
	if (total !== undefined) {
		const ofChart = messages.drillOfChart ?? ENGLISH_DRILL.drillOfChart;
		return ofChart?.(formatHeadline(total, valueColumn(summary), format, summary.value));
	}
	const ofWhole = messages.drillOfWhole ?? ENGLISH_DRILL.drillOfWhole;
	return ofWhole?.(wholeName(summary, parent, messages));
}

/**
 * The share, drawn: at the end of the value's line the percent and what it is a percent of,
 * and under the line a bar that is this much of its whole. The picture is for the eye; a
 * screen reader hears the one sentence that says it.
 */
function Share(props: { summary: DrillSummary; parent: string | undefined }) {
	const format = useDashboards();
	const share = props.summary.share;
	const said = shareText(props.summary, props.parent, format);
	if (share === undefined || said === null) return null;
	const percent = formatCell(share.value, { format: "percent", fraction: true }, format);
	const part = Math.min(1, Math.max(0, share.value));
	const fill: CSSProperties & { "--dd-fill": string } = { "--dd-fill": `${String(part * 100)}%` };
	return (
		<>
			<p className="dd-drill-share">
				<span aria-hidden="true">
					<strong>{percent}</strong> {wholeText(props.summary, props.parent, format)}
				</span>
				<span className="dd-sr-only">{said}</span>
			</p>
			<span className="dd-drill-whole" aria-hidden="true" style={fill} />
		</>
	);
}

/**
 * The panel's large number. Where it is rounded, the amount in full is a pointer away (its
 * `title`) and in the page too, where a screen reader finds it: a `title` is a pointer's alone.
 */
function Headline({ shown, full }: { shown: string; full: string }) {
	const id = useId();
	if (shown === full) return <strong>{shown}</strong>;
	return (
		<>
			<strong title={full} aria-describedby={id}>
				{shown}
			</strong>
			<span id={id} className="dd-sr-only">
				{full}
			</span>
		</>
	);
}

/** The range of the time step a path reads in, the last one: the bucket's own, so far. */
export const pathPeriod = (path: readonly DrillCrumb[]): ResolvedRange | undefined =>
	path.flatMap((c) => [c, ...(c.parts ?? [])]).findLast((c) => c.bucket !== undefined)?.bucket;

/**
 * The value, the rows behind it when they differ, its share, and what the viewer should know
 * about it. It is dated by `period` when it is one time step's (`pathPeriod`), else the tile's.
 */
export function Value({
	summary,
	period,
	parent,
	dated,
	onRefresh,
}: {
	summary: DrillSummary;
	period?: ResolvedRange | undefined;
	parent: string | undefined;
	/** `false` where the picture beside the details says the dates. */
	dated?: boolean | undefined;
	onRefresh: () => void;
}) {
	const format = useDashboards();
	const value = formatFull(summary.value, valueColumn(summary), format);
	// The panel's large number is a headline, as the tile's it was opened from: an amount of a
	// thousand or more in whole units, and in full a pointer away.
	const headline = formatHeadline(summary.value, valueColumn(summary), format);
	const rows = rowsLine(summary, format);
	const counted = sameCount(summary);
	const label = summary.column?.label ?? (counted ? nounOnly(summary, format) : undefined);
	return (
		<div className="dd-drill-value" data-share={summary.share !== undefined || undefined}>
			<p className="dd-drill-stat">
				<Headline shown={headline} full={value} />
				{label === undefined ? null : <span>{label}</span>}
			</p>
			<Share summary={summary} parent={parent} />
			{rows !== undefined && !counted ? <p className="dd-drill-rows">{rows}</p> : null}
			<Notes summary={summary} period={period} value={value} dated={dated} onRefresh={onRefresh} />
		</div>
	);
}
