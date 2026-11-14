import type { DrillCrumb, DrillSummary } from "@derive-to/dashboards-core";
import { useEffect, useRef } from "react";
import { useDashboards } from "../context";
import { formatCell, formatInstantAt } from "../format";

type Format = ReturnType<typeof useDashboards>;

const countOf = (cell: DrillSummary["value"] | undefined) =>
	typeof cell === "object" && cell !== null ? Number(cell.v) : Number(cell);

/** A number of rows in words: "36 orders" with the source's noun, else "36 rows". */
function rowsText(count: DrillSummary["itemCount"], summary: DrillSummary, format: Format) {
	if (count === undefined) return count;
	const text = formatCell(count, { type: "int" }, format);
	const noun = summary.noun;
	if (noun === undefined) return format.messages.drillRows(text);
	return `${text} ${countOf(count) === 1 ? noun.one : noun.other}`;
}

/** Whether the line is the row count itself (a count of its rows), so the header says it once. */
const sameCount = (summary: DrillSummary) =>
	summary.semantics === "rows" &&
	summary.itemCount !== undefined &&
	summary.column?.type === "int" &&
	JSON.stringify(summary.itemCount) === JSON.stringify(summary.value);

/** The source's noun alone, for a count that is its rows: "orders". */
function nounOnly(summary: DrillSummary, format: Format): string {
	const n = countOf(summary.value);
	if (summary.noun === undefined) return format.messages.drillNoun(n);
	return n === 1 ? summary.noun.one : summary.noun.other;
}

/** The panel's head: Back, its title, Close. The title takes focus whenever the step changes. */
export function DrillHead(props: {
	title: string;
	step: string;
	onBack: () => void;
	onClose: () => void;
}) {
	const { messages } = useDashboards();
	const heading = useRef<HTMLHeadingElement>(null);
	const { step } = props;
	useEffect(() => {
		if (step !== "") heading.current?.focus({ preventScroll: true });
	}, [step]);
	return (
		<header className="dd-panel-head dd-drill-head">
			<button type="button" className="dd-button dd-quiet" onClick={props.onBack}>
				‹ {messages.drillBack}
			</button>
			<h3 ref={heading} tabIndex={-1}>
				{props.title}
			</h3>
			<button
				type="button"
				className="dd-button dd-quiet"
				aria-keyshortcuts="Escape"
				onClick={props.onClose}
			>
				{messages.close}
			</button>
		</header>
	);
}

/** One breadcrumb's text: a time point at its grain in the dashboard's zone, Other of its field, a missing value by its field. */
export function crumbText(c: DrillCrumb, format: Format, timeZone: string | undefined): string {
	const { messages } = format;
	if (c.parts !== undefined)
		return c.parts
			.filter((p) => p.kind !== "search")
			.map((p) => crumbText(p, format, timeZone))
			.join(" · ");
	if (c.kind === "other") return messages.drillOtherOf(c.label);
	if (c.kind === "search")
		return `"${typeof c.value === "string" ? c.value : JSON.stringify(c.value)}"`;
	if (c.value === null) return messages.drillNone(c.label);
	if (c.kind === "time" && typeof c.value === "string") {
		const date = formatInstantAt(c.value, c.grain ?? "day", format.locale, timeZone);
		return c.grain === "week" ? messages.drillWeekOf(date) : date;
	}
	return formatCell(c.value, {}, format);
}

/** The path as breadcrumbs: the tile, then each step, each going back to it. */
export function Crumbs(props: {
	root: string;
	path: readonly DrillCrumb[];
	timeZone: string | undefined;
	onGoTo: (steps: number) => void;
}) {
	const format = useDashboards();
	return (
		<nav className="dd-drill-crumbs" aria-label={format.messages.drillTitle}>
			<ol>
				<li>
					<button
						type="button"
						onClick={() => {
							props.onGoTo(0);
						}}
					>
						{format.messages.drillRoot(props.root)}
					</button>
				</li>
				{props.path.map((c, i) =>
					c.kind === "total" ? null : (
						<li
							key={`${c.label}-${String(i)}`}
							aria-current={i === props.path.length - 1 ? "step" : undefined}
						>
							{i === props.path.length - 1 ? (
								<span>{crumbText(c, format, props.timeZone)}</span>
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

/** The value as the line reads it: a ratio as a percent when its column says so. */
const valueColumn = (summary: DrillSummary) =>
	summary.semantics === "ratio" && summary.column?.format === undefined
		? { ...summary.column, format: "percent" as const, type: "float" as const }
		: summary.column;

/** For the period before: the note that these are its rows, with its dates. */
function Earlier({ summary }: { summary: DrillSummary }) {
	const format = useDashboards();
	const { messages } = format;
	const { range } = summary;
	if (summary.previous !== true || range === undefined) return null;
	const zone = summary.receipt.calendar.timezone;
	const day = (at: string) => formatInstantAt(at, "day", format.locale, zone);
	return (
		<p className="dd-drill-period">
			{messages.drillEarlier(messages.drillRange(day(range.from), day(range.to)))}
		</p>
	);
}

/** The notes under the value: the period before, a moved value (the viewer's own link only), a shared link's limits. */
function Notes({
	summary,
	value,
	onRefresh,
}: {
	summary: DrillSummary;
	value: string;
	onRefresh: () => void;
}) {
	const format = useDashboards();
	const { messages } = format;
	const clicked = summary.clicked;
	const moved =
		summary.foreign !== true &&
		clicked !== undefined &&
		JSON.stringify(clicked) !== JSON.stringify(summary.value);
	return (
		<>
			<Earlier summary={summary} />
			{moved ? (
				<p className="dd-tile-note" role="status">
					{messages.drillMoved(value, formatCell(clicked, valueColumn(summary), format))}{" "}
					<button type="button" className="dd-button dd-quiet" onClick={onRefresh}>
						{messages.drillRefresh}
					</button>
				</p>
			) : null}
			{summary.omitted === true ? (
				<p className="dd-tile-note" role="status">
					{messages.drillOmitted}
				</p>
			) : null}
			{summary.foreign === true ? (
				<p className="dd-tile-note">
					{messages.drillYours(summary.noun?.other ?? messages.drillNoun(2))}
				</p>
			) : null}
		</>
	);
}

/** The value, the rows behind it when they differ, its share, and what the viewer should know about it. */
export function Value({
	summary,
	parent,
	onRefresh,
}: {
	summary: DrillSummary;
	parent: string | undefined;
	onRefresh: () => void;
}) {
	const format = useDashboards();
	const value = formatCell(summary.value, valueColumn(summary), format);
	const rows = rowsLine(summary, format);
	const share =
		summary.share === undefined
			? undefined
			: new Intl.NumberFormat(format.locale, { style: "percent" }).format(summary.share.value);
	return (
		<div className="dd-drill-value">
			<p>
				<strong>{value}</strong>
				{rows === undefined ? null : sameCount(summary) ? (
					<span> {nounOnly(summary, format)}</span>
				) : (
					<span> · {rows}</span>
				)}
				{share === undefined ? null : (
					<span>
						{" "}
						·{" "}
						{format.messages.drillShare(share, summary.share?.of === "parent" ? parent : undefined)}
					</span>
				)}
			</p>
			<Notes summary={summary} value={value} onRefresh={onRefresh} />
		</div>
	);
}
