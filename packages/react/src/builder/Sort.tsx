import { useDashboards } from "../context";
import { rowOrderOf } from "./entries";
import { Chip, Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";

/** The most rows a tile is asked to keep. */
const ROWS_MOST = 1000;

/** The entry the rows are in order of, picked from the query's own: measures, groups, calcs. */
function OrderSelect({ b, by }: { b: Builder; by: string | undefined }) {
	const { messages } = useDashboards();
	const query = b.state.query;
	const ids = [
		...(query?.measures ?? []).map((m) => m.id),
		...(query?.dimensions ?? []).map((d) => d.id),
		...(query?.calc ?? []).map((c) => c.id),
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

/**
 * The order of a grouped tile's rows and how many it keeps. A tile of one figure has no rows to
 * order, so the section shows once the query groups by a field.
 */
export function SortSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const query = b.state.query;
	if (query === undefined || (query.dimensions ?? []).length === 0) return null;
	const order = rowOrderOf(query);
	const said = order === undefined ? undefined : { label: b.entryLabel(order.by), dir: order.dir };
	return (
		<Section title={messages.sortSection} summary={messages.sortSummary(said, query.limit)}>
			<div className="dd-form">
				<span className="dd-form-label">{messages.orderRowsBy}</span>
				<OrderSelect b={b} by={order?.by} />
			</div>
			{order === undefined ? null : (
				<div className="dd-chips">
					<Chip
						on={order.dir === "desc"}
						label={messages.sortDirs.desc}
						onClick={() => {
							b.setOrder({ by: order.by, dir: "desc" });
						}}
					/>
					<Chip
						on={order.dir === "asc"}
						label={messages.sortDirs.asc}
						onClick={() => {
							b.setOrder({ by: order.by, dir: "asc" });
						}}
					/>
				</div>
			)}
			<RowLimit b={b} limit={query.limit} />
		</Section>
	);
}
