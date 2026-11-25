import type { DrillGroupedView } from "@derive-to/dashboards-core";
import type { CSSProperties, ReactNode } from "react";
import { useDashboards } from "../context";
import { type Bar, barsOf } from "./Bars";

/** The most columns the glance draws: past it neighbours share one, so none is thinner than a pixel can show. */
const MOST = 60;

/** A column of the glance: how tall, from where, as shares of the lane's height. */
type Column = { tall: number; from: number; negative: boolean; partial: boolean };

/** The least a column is drawn at, so a period with nothing still has its place. */
const LEAST = 3;

/** The tallest of some bars, by how far each stands from nothing. */
const tallest = (bars: readonly Bar[]) =>
	bars.reduce((most, bar) => (bar.width > most.width ? bar : most));

/** At most `MOST` bars: where there are more periods, each run of neighbours is its tallest. */
function gathered(bars: readonly Bar[]): Bar[] {
	const run = Math.ceil(bars.length / MOST);
	if (run <= 1) return [...bars];
	return Array.from({ length: Math.ceil(bars.length / run) }, (_, i) => {
		const together = bars.slice(i * run, (i + 1) * run);
		const part = together.some((bar) => bar.note !== undefined);
		const { note: _note, ...top } = tallest(together);
		return part ? { ...top, note: "" } : top;
	});
}

/** How far the tallest of some bars reaches; nothing for none. */
const reach = (bars: readonly Bar[]) => Math.max(0, ...bars.map((bar) => bar.width));

/**
 * The columns of a glance and where nothing is in its lane: all on the floor where no value is
 * below nothing; else above and below a line of nothing, each side given the room its
 * furthest value needs.
 */
function columnsOf(bars: readonly Bar[]): { columns: Column[]; zero: number } {
	const down = reach(bars.filter((bar) => bar.negative));
	const up = reach(bars.filter((bar) => !bar.negative));
	const all = Math.max(up + down, 1);
	const zero = (down / all) * 100;
	const columns = gathered(bars).map((bar) => {
		const tall = Math.max((bar.width / all) * 100, LEAST);
		return {
			tall,
			from: bar.negative ? zero - tall : zero,
			negative: bar.negative,
			partial: bar.note !== undefined,
		};
	});
	return { columns, zero };
}

/** A column's place in the lane, for the stylesheet to draw it by. */
const placed = (column: Column): CSSProperties & { "--dd-tall": string; "--dd-from": string } => ({
	"--dd-tall": `${String(column.tall)}%`,
	"--dd-from": `${String(Math.max(column.from, 0))}%`,
});

/** The label, the last whole period named with its value, and a column a period. */
function Drawn({ label, bars }: { label: string; bars: readonly Bar[] }) {
	const last = bars.findLast((bar) => bar.note === undefined) ?? bars.at(-1);
	const { columns, zero } = columnsOf(bars);
	const line: CSSProperties & { "--dd-zero": string } = { "--dd-zero": `${String(zero)}%` };
	return (
		<>
			<span className="dd-drill-glance-said">
				<span>{label}</span>
				{last === undefined ? null : (
					<span className="dd-drill-glance-at">
						<span>{last.name}</span> <strong>{last.text}</strong>
					</span>
				)}
			</span>
			<span
				className="dd-drill-glance-columns"
				data-signed={zero > 0 || undefined}
				style={line}
				aria-hidden="true"
			>
				{columns.map((column, i) => (
					<i
						// biome-ignore lint/suspicious/noArrayIndexKey: an answer's periods are in time order; a period's place is its identity.
						key={i}
						data-partial={column.partial || undefined}
						data-negative={column.negative || undefined}
						style={placed(column)}
					/>
				))}
			</span>
		</>
	);
}

/**
 * A picture only: its place held while it is read, or beside Over time itself, which says the
 * same below it in full.
 */
function Still({ loading, children }: { loading?: boolean; children: ReactNode }) {
	return (
		<div className="dd-drill-glance" data-loading={loading} aria-hidden="true">
			{children}
		</div>
	);
}

/**
 * The step over time at a glance, beside its value: a column a period, the last whole period
 * named with its value. It is a button that opens Over time, where the columns can be read
 * and opened; with Over time open (no `onOpen`) it stays as a picture, so the header is the
 * same on every view. While it is read its place is held, and whatever comes is drawn in that
 * place, so the header never changes shape: one period is one column, values below nothing
 * hang from a line of nothing, and more periods than there is room for share columns.
 */
export function Glance(props: {
	view: DrillGroupedView | undefined;
	loading: boolean;
	entry?: string | undefined;
	onOpen: (() => void) | undefined;
}) {
	const format = useDashboards();
	const label = format.messages.drillViews.trend;
	if (props.view === undefined)
		return props.loading ? (
			<Still loading>
				<span className="dd-drill-glance-said">{label}</span>
				<span className="dd-drill-glance-columns" />
			</Still>
		) : null;
	const bars = barsOf(props.view, props.entry, format).map(({ bar }) => bar);
	const drawn = <Drawn label={label} bars={bars} />;
	if (props.onOpen === undefined) return <Still>{drawn}</Still>;
	return (
		<button type="button" className="dd-drill-glance" aria-label={label} onClick={props.onOpen}>
			{drawn}
		</button>
	);
}
