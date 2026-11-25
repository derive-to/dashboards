import type { DrillGroupedView } from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import { useDashboards } from "../context";
import { type Bar, barsOf } from "./Bars";

/** Past this many periods a column is thinner than a pixel can show: the glance is left out. */
const MOST = 60;

/**
 * Whether columns from a floor can say these periods: more than one to compare, each wide
 * enough to see, none below nothing.
 */
const drawable = (bars: readonly Bar[]) =>
	bars.length >= 2 && bars.length <= MOST && !bars.some((bar) => bar.negative);

/** The label, the last whole period named with its value, and a column a period. */
function Drawn({ label, bars }: { label: string; bars: readonly Bar[] }) {
	const last = bars.findLast((bar) => bar.note === undefined) ?? bars.at(-1);
	return (
		<>
			<span className="dd-drill-glance-said">
				<span>{label}</span>
				{last === undefined ? null : (
					<span>
						{last.name} <strong>{last.text}</strong>
					</span>
				)}
			</span>
			<span className="dd-drill-glance-columns" aria-hidden="true">
				{bars.map((bar, i) => (
					<i
						// biome-ignore lint/suspicious/noArrayIndexKey: an answer's periods are in time order; a period's place is its identity.
						key={i}
						data-partial={bar.note !== undefined || undefined}
						style={{ blockSize: `${String(Math.max(bar.width, 3))}%` }}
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
 * same on every view. While it is read its place is held, so nothing moves when it comes.
 * Left out where there is nothing to compare (one period), too much to draw, or a value below
 * nothing, which columns from a floor would misdraw.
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
	if (!drawable(bars)) return null;
	const drawn = <Drawn label={label} bars={bars} />;
	if (props.onOpen === undefined) return <Still>{drawn}</Still>;
	return (
		<button type="button" className="dd-drill-glance" aria-label={label} onClick={props.onOpen}>
			{drawn}
		</button>
	);
}
