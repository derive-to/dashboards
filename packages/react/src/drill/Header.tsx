import type { DrillCrumb, DrillSummary, ResolvedRange } from "@derive-to/dashboards-core";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { bucketName } from "../bucket-name";
import { useDashboards } from "../context";
import { formatCell, formatInstantAt } from "../format";
import { formatFull, formatHeadline } from "../headline";
import { countOf, countText } from "./counts";
import { Notes, valueColumn } from "./Notes";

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

type TrailTitle = { title: string; step: string; onRoot?: (() => void) | undefined };

function FocusTitle(props: TrailTitle) {
	const { messages } = useDashboards();
	const heading = useRef<HTMLHeadingElement>(null);
	const { step } = props;
	useEffect(() => {
		if (step !== "") heading.current?.focus({ preventScroll: true });
	}, [step]);
	return (
		<h3 ref={heading} tabIndex={-1}>
			{props.onRoot === undefined ? (
				props.title
			) : (
				<button type="button" className="dd-drill-root" onClick={props.onRoot}>
					{messages.drillRoot(props.title)}
				</button>
			)}
		</h3>
	);
}

/** The panel's head: Back, its title, Close. The title takes focus whenever the step changes. */
export function DrillHead(
	props: TrailTitle & {
		onBack?: (() => void) | undefined;
		children: ReactNode;
		onClose: () => void;
	},
) {
	const { messages } = useDashboards();
	return (
		<header className="dd-panel-head dd-drill-head">
			{props.onBack === undefined ? null : (
				<button
					type="button"
					className="dd-drill-icon"
					aria-label={messages.drillBack}
					title={messages.drillBack}
					onClick={props.onBack}
				>
					<span className="dd-direction" aria-hidden="true">
						‹
					</span>
				</button>
			)}
			<div className="dd-drill-trail">
				<FocusTitle {...props} />
				{props.children}
			</div>
			<button
				type="button"
				className="dd-drill-icon dd-drill-close"
				aria-label={messages.close}
				title={messages.close}
				aria-keyshortcuts="Escape"
				onClick={props.onClose}
			>
				<span aria-hidden="true">×</span>
			</button>
		</header>
	);
}

/** One breadcrumb's text: a time point at its grain in the dashboard's zone, Other of its field, a missing value by its field. */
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
	if (c.kind === "time" && typeof c.value === "string") {
		// Its day is cut in the answer's zone, which is not known until the answer comes: until
		// then the step is named by its field, never by a day read in the reader's own zone.
		if (timeZone === undefined) return c.label;
		const date = formatInstantAt(c.value, c.grain ?? "day", format.locale, timeZone);
		return bucketName(c.grain === "week" ? messages.drillWeekOf(date) : date, c.bucket, messages);
	}
	return formatCell(c.value, {}, format);
}

/** The path as breadcrumbs: the tile, then each step, each going back to it. */
export function Crumbs(props: {
	path: readonly DrillCrumb[];
	timeZone: string | undefined;
	onGoTo: (steps: number) => void;
}) {
	const format = useDashboards();
	if (props.path.every((c) => c.kind === "total")) return null;
	return (
		<nav className="dd-drill-crumbs" aria-label={format.messages.drillTitle}>
			<ol>
				{props.path.map((c, i) =>
					c.kind === "total" ? null : (
						<li
							key={`${c.label}-${String(i)}`}
							aria-current={i === props.path.length - 1 ? "step" : undefined}
						>
							{i === props.path.length - 1 ? (
								<span>
									{c.kind === "group" && !c.parts && c.value !== null && c.value !== "" ? (
										<small className="dd-sr-only">{c.label} </small>
									) : null}
									{crumbText(c, format, props.timeZone)}
								</span>
							) : (
								<button
									type="button"
									onClick={() => {
										props.onGoTo(i + 1);
									}}
								>
									{crumbText(c, format, props.timeZone)}
								</button>
							)}
						</li>
					),
				)}
			</ol>
		</nav>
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

/** A value as a plain number, for a share to give back the total it is a part of. */
function numberOf(value: DrillSummary["value"]): number | undefined {
	if (typeof value === "number") return value;
	if (value !== null && typeof value === "object" && "v" in value) return Number(value.v);
	return undefined;
}

/**
 * The whole chart a first step is a share of, written out: the share alone says "of what" only
 * by a measure's name ("of the total for “Sessions”"), which a reader has to work back from.
 */
function chartTotal(summary: DrillSummary, format: Format): string | undefined {
	const value = numberOf(summary.value);
	const share = summary.share?.value;
	if (value === undefined || share === undefined || share <= 0 || !Number.isFinite(value)) return;
	const total = value / share;
	// A count's total is a whole number of rows; the share it came from was rounded.
	return formatFull(
		summary.counted === true ? Math.round(total) : total,
		valueColumn(summary),
		format,
	);
}

function shareText(summary: DrillSummary, parent: string | undefined, format: Format) {
	const share = summary.share;
	if (share === undefined) return null;
	const percent = formatCell(share.value, { format: "percent", fraction: true }, format);
	const { messages } = format;
	if (share.of === "tile") {
		const total = chartTotal(summary, format);
		if (total !== undefined && messages.drillShareOfChart !== undefined)
			return messages.drillShareOfChart(percent, total);
	}
	const metric = summary.column?.label;
	const tile = metric === undefined ? undefined : messages.drillMetricTotal?.(metric);
	return messages.drillShare(percent, share.of === "parent" ? parent : tile);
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
	onRefresh,
}: {
	summary: DrillSummary;
	period?: ResolvedRange | undefined;
	parent: string | undefined;
	onRefresh: () => void;
}) {
	const format = useDashboards();
	const value = formatFull(summary.value, valueColumn(summary), format);
	// The panel's large number is a headline, as the tile's it was opened from: an amount of a
	// thousand or more in whole units, and in full a pointer away.
	const headline = formatHeadline(summary.value, valueColumn(summary), format);
	const rows = rowsLine(summary, format);
	const share = shareText(summary, parent, format);
	const counted = sameCount(summary);
	const label = summary.column?.label ?? (counted ? nounOnly(summary, format) : undefined);
	return (
		<div className="dd-drill-value">
			<p className="dd-drill-stat">
				<Headline shown={headline} full={value} />
				{label === undefined ? null : <span>{label}</span>}
			</p>
			{rows !== undefined && !counted ? <p>{rows}</p> : null}
			{share === null ? null : <p>{share}</p>}
			<Notes summary={summary} period={period} value={value} onRefresh={onRefresh} />
		</div>
	);
}
