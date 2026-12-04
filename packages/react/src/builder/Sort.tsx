import type { StoredQuery } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { typedFigures } from "./display";
import { ROWS_MOST, type RowOrder, rowOrderOf } from "./entries";
import { Chip, Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";

/** The entry the rows are in order of, picked from the query's own: measures, groups, calcs. */
function OrderSelect({ b, by }: { b: Builder; by: string | undefined }) {
	const { messages } = useDashboards();
	const query = b.state.query;
	const ids = [
		...(query?.measures ?? []).map((m) => m.id),
		...(query?.dimensions ?? []).map((d) => d.id),
		...(query?.calc ?? []).map((c) => c.id).filter((id) => !typedFigures(query).has(id)),
	];
	return (
		<select
			className="dd-control"
			aria-label={messages.orderRowsBy}
			value={by ?? ""}
			onChange={(event) => {
				const id = ids.find((entry) => entry === event.target.value);
				b.setOrder(id === undefined ? undefined : { by: id, dir: "desc" });
			}}
		>
			<option value="">{messages.sortOwn}</option>
			{ids.map((id) => (
				<option key={id} value={id}>
					{b.entryLabel(id)}
				</option>
			))}
		</select>
	);
}

/** How many of the rows are kept; empty keeps them all. */
function RowLimit({ b, limit }: { b: Builder; limit: number | undefined }) {
	const { messages } = useDashboards();
	return (
		<label className="dd-row">
			{messages.rowLimit}
			<input
				type="number"
				min={1}
				max={ROWS_MOST}
				placeholder={messages.rowLimitAll}
				value={limit ?? ""}
				onChange={(event) => {
					const n = Number(event.target.value);
					b.setLimit(event.target.value === "" ? undefined : n);
				}}
			/>
		</label>
	);
}

/** Which way the rows run, once they are in order of an entry. */
function Direction({ b, order }: { b: Builder; order: RowOrder | undefined }) {
	const { messages } = useDashboards();
	if (order === undefined) return null;
	return (
		<div className="dd-chips">
			{(["desc", "asc"] as const).map((dir) => (
				<Chip
					key={dir}
					on={order.dir === dir}
					label={messages.sortDirs[dir]}
					onClick={() => {
						b.setOrder({ by: order.by, dir });
					}}
				/>
			))}
		</div>
	);
}

/** Whether a query has rows to order: it groups by a field, or by a grain of time. */
const hasRows = (query: StoredQuery) =>
	(query.dimensions ?? []).length > 0 || query.time?.grain !== undefined;

/**
 * The order of a tile's rows and how many it keeps. A tile of one figure has no rows to order,
 * so the section shows once the query groups by a field or by a grain of time.
 */
export function SortSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const query = b.state.query;
	if (query === undefined || !hasRows(query)) return null;
	const order = rowOrderOf(query);
	const said = order === undefined ? undefined : { label: b.entryLabel(order.by), dir: order.dir };
	return (
		<Section title={messages.sortSection} summary={messages.sortSummary(said, query.limit)}>
			<div className="dd-form">
				<span className="dd-form-label">{messages.orderRowsBy}</span>
				<OrderSelect b={b} by={order?.by} />
			</div>
			<Direction b={b} order={order} />
			<RowLimit b={b} limit={query.limit} />
		</Section>
	);
}
