import type { DrillCrumb, DrillSummary } from "@derive-to/dashboards-core";
import { useEffect, useRef } from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";

/** A number of rows in words: "36 orders" with the source's noun, else "36 rows". */
function rowsText(
	summary: DrillSummary,
	format: ReturnType<typeof useDashboards>,
): string | undefined {
	const count = summary.itemCount;
	if (count === undefined) return undefined;
	const text = formatCell(count, { type: "int" }, format);
	const n = typeof count === "object" && count !== null ? Number(count.v) : Number(count);
	const noun = summary.noun;
	if (noun === undefined) return format.messages.drillRows(text);
	return `${text} ${n === 1 ? noun.one : noun.other}`;
}

/** Whether the value is the row count itself (a count), so the header says it once. */
const sameCount = (summary: DrillSummary) =>
	summary.itemCount !== undefined &&
	JSON.stringify(summary.itemCount) === JSON.stringify(summary.value);

/** The source's noun alone, for a count that is its rows: "orders". */
function nounOnly(summary: DrillSummary, format: ReturnType<typeof useDashboards>): string {
	const n = numberOfCell(summary.value);
	if (summary.noun === undefined) return format.messages.drillNoun(n);
	return n === 1 ? summary.noun.one : summary.noun.other;
}

const numberOfCell = (cell: DrillSummary["value"]) =>
	typeof cell === "object" && cell !== null ? Number(cell.v) : Number(cell);

/** The panel's head: Back, its title (focused when it opens), Close. */
export function DrillHead(props: { title: string; onBack: () => void; onClose: () => void }) {
	const { messages } = useDashboards();
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		heading.current?.focus();
	}, []);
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

/** The path as breadcrumbs: the tile, then each step, each going back to it. */
export function Crumbs(props: {
	root: string;
	path: readonly DrillCrumb[];
	onGoTo: (steps: number) => void;
}) {
	const format = useDashboards();
	const text = (c: DrillCrumb) =>
		c.kind === "other"
			? `${c.label}: ${format.messages.other}`
			: formatCell(c.value, c.kind === "time" ? { type: "time" } : {}, format);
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
								<span>{text(c)}</span>
							) : (
								<button
									type="button"
									onClick={() => {
										props.onGoTo(i + 1);
									}}
								>
									{text(c)}
								</button>
							)}
						</li>
					),
				)}
			</ol>
		</nav>
	);
}

/** The value, the rows behind it when they differ, its share, and a line when it moved since the chart loaded. */
export function Value({ summary }: { summary: DrillSummary }) {
	const format = useDashboards();
	const value = formatCell(summary.value, summary.column, format);
	const rows = rowsText(summary, format);
	const clicked = summary.clicked;
	const moved = clicked !== undefined && JSON.stringify(clicked) !== JSON.stringify(summary.value);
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
				{share === undefined ? null : <span> · {format.messages.drillShare(share)}</span>}
			</p>
			{moved ? (
				<p className="dd-tile-note" role="status">
					{format.messages.drillMoved(value, formatCell(clicked, summary.column, format))}
				</p>
			) : null}
		</div>
	);
}
