import {
	type DrillAnswer,
	type DrillComparisonView,
	type DrillState,
	isMark,
	MAX_DRILL_STEPS,
	type ResultCell,
} from "@derive-to/dashboards-core";
import { Fragment, type ReactNode, useId, useState } from "react";
import { useDashboards } from "../context";
import { formatCell, groupText } from "../format";
import { formatPeriod } from "../format-time";
import { isTotal } from "../renderers/table-scale";
import { crumbText } from "./Header";
import { rowEntry } from "./state";
import { useDrill } from "./useDrill";

type RowProps = { view: DrillComparisonView; row: readonly ResultCell[] };
type Toggle = { controls: string; expanded: boolean; label: string; click: () => void };

function GroupName({ label }: { label: string }) {
	return label.split(/(?<=[_-])/u).map((part, i) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: fragments are the ordered parts of a single text label.
		<Fragment key={i}>
			{i > 0 && <wbr />}
			{part}
		</Fragment>
	));
}

function GroupRow({
	view,
	row,
	toggle,
	child,
}: RowProps & { toggle?: Toggle | undefined; child?: string }) {
	const format = useDashboards();
	const [, ...metrics] = view.answer.columns;
	const value = row[0] ?? null;
	const label = groupLabel({ view, row }, format);
	return (
		<tr
			data-child={child === undefined ? undefined : true}
			data-mark={isMark(value) ? value.mark : undefined}
		>
			<th scope="row">
				{child !== undefined && <span className="dd-sr-only">{child} · </span>}
				{toggle ? (
					<button
						type="button"
						aria-label={toggle.label}
						aria-expanded={toggle.expanded}
						aria-controls={toggle.controls}
						onClick={toggle.click}
					>
						<span className="dd-disclosure dd-direction" aria-hidden="true">
							›
						</span>
						<GroupName label={label} />
					</button>
				) : (
					<GroupName label={label} />
				)}
			</th>
			{metrics.map((column, i) => (
				<td key={column.id}>{formatCell(row[i + 1] ?? null, column, format)}</td>
			))}
		</tr>
	);
}

function InlineNote({ columns, children }: { columns: number; children: ReactNode }) {
	return (
		<tr data-child="true">
			<td colSpan={columns} className="dd-comparison-note" aria-live="polite">
				{children}
			</td>
		</tr>
	);
}

/** Fetch a group's children only while it is open. Keep every value under its parent column. */
function Children(props: { state: DrillState; columns: number; label: string; parent: string }) {
	const { messages } = useDashboards();
	const [state, setState] = useState<DrillState | undefined>(props.state);
	const d = useDrill({ state, onStateChange: setState });
	if (d.status === "error")
		return (
			<InlineNote columns={props.columns}>
				{messages.drillFailed}{" "}
				<button type="button" onClick={d.retry}>
					{messages.drillRetry}
				</button>
			</InlineNote>
		);
	const view = d.shown;
	if (view?.by !== "comparison")
		return <InlineNote columns={props.columns}>{messages.loading}</InlineNote>;
	if (view.answer.unreadable || view.omitted)
		return <InlineNote columns={props.columns}>{messages.noAccess}</InlineNote>;
	const rows = view.answer.rows.filter((row) => !isTotal(row));
	if (rows.length === 0)
		return <InlineNote columns={props.columns}>{messages.drillNoGroups}</InlineNote>;
	return (
		<>
			<tr className="dd-comparison-subhead">
				<th colSpan={props.columns}>{props.label}</th>
			</tr>
			{rows.map((row) => (
				<GroupRow key={JSON.stringify(row[0])} view={view} row={row} child={props.parent} />
			))}
		</>
	);
}

function groupLabel(props: RowProps, format: ReturnType<typeof useDashboards>) {
	const value = props.row[0] ?? null;
	const column = props.view.answer.columns[0];
	return groupText(value, column, format);
}

function Group(props: RowProps & { state: DrillState; index: number }) {
	const format = useDashboards();
	const [expanded, setExpanded] = useState(false);
	const childrenId = useId();
	const { view, row, state } = props;
	const field = view.thenBy;
	const selection = rowEntry(view.drill, props.index);
	const terminal = isMark(row[0] ?? null) || state.path.length >= MAX_DRILL_STEPS;
	if (!field || selection === undefined || terminal)
		return (
			<tbody>
				<GroupRow {...props} />
			</tbody>
		);
	const label = groupLabel(props, format);
	return (
		<>
			<tbody>
				<GroupRow
					{...props}
					toggle={{
						controls: childrenId,
						expanded,
						label: `${label} · ${format.messages.drillBy} ${field.label}`,
						click: () => {
							setExpanded(!expanded);
						},
					}}
				/>
			</tbody>
			<tbody id={childrenId} hidden={!expanded} aria-label={label}>
				{expanded && (
					<Children
						key={selection}
						state={{
							...state,
							path: [...state.path, selection],
							view: { by: "comparison", member: field.id },
						}}
						columns={view.answer.columns.length}
						parent={label}
						label={field.label}
					/>
				)}
			</tbody>
		</>
	);
}

function ComparisonTable({
	label,
	view,
	state,
}: {
	label: string;
	view: DrillComparisonView;
	state: DrillState;
}) {
	const { columns, rows } = view.answer;
	return (
		<div className="dd-comparison-scroll">
			<table aria-label={label} style={{ minWidth: `${17 + (columns.length - 1) * 10}ch` }}>
				<thead>
					<tr>
						{columns.map((c) => (
							<th scope="col" key={c.id}>
								{c.label}
							</th>
						))}
					</tr>
				</thead>
				{rows.map((row, index) => (
					<Group key={JSON.stringify(row[0])} row={row} index={index} view={view} state={state} />
				))}
			</table>
		</div>
	);
}

function ComparisonHeading({
	answer,
	label,
	by,
	receipt,
}: {
	answer: DrillAnswer;
	label: string;
	by: string;
	receipt: DrillComparisonView["answer"]["receipt"];
}) {
	const format = useDashboards();
	const last = answer.path.at(-1);
	return (
		<header>
			<h4>
				{last?.kind === "group" && !last.parts && last.value !== null ? (
					<small>{last.label} </small>
				) : null}
				{label}
			</h4>
			<p>
				{by}
				{receipt.range && <> · {formatPeriod(receipt.range, format, receipt.calendar.timezone)}</>}
			</p>
		</header>
	);
}

export function Comparison({ answer, view }: { answer: DrillAnswer; view: DrillComparisonView }) {
	const format = useDashboards();
	const { messages } = format;
	const { columns, rows, receipt } = view.answer;
	const last = answer.path.at(-1);
	const label = last ? crumbText(last, format, receipt.calendar.timezone) : messages.total;
	const field = columns[0]?.label ?? "";
	const by = messages.drillGroupedBy?.(field) ?? field;
	if (view.answer.unreadable) return <p role="status">{messages.noAccess}</p>;
	return (
		<section className="dd-comparison">
			<ComparisonHeading answer={answer} label={label} by={by} receipt={receipt} />
			{view.omitted && <p role="status">{messages.drillOmitted}</p>}
			{rows.length === 0 ? (
				<p>{messages.drillNoGroups}</p>
			) : (
				<ComparisonTable label={`${label} · ${by}`} view={view} state={answer.state} />
			)}
		</section>
	);
}
