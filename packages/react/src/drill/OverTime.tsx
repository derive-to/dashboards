import type { DrillGroupedView, ResolvedRange } from "@derive-to/dashboards-core";
import { useContext } from "react";
import { createPortal } from "react-dom";
import { useDashboards } from "../context";
import { barsOf } from "./Bars";
import { Choice } from "./Controls";
import { pathPeriod } from "./Header";
import { DrillPicture, TileBeside } from "./modal-context";
import { Period, TrendPeriod } from "./Notes";
import { Columns } from "./Trend";
import type { DrillController } from "./useDrill";
import { ENGLISH_DRILL } from "./words";

// The step over time, on the picture's side of the dashboard's modal: under the tile that was
// clicked, the one part of it the drill is of, a column a period. It is the same picture Over
// time draws as a view where there is no such side (a phone), read beside whatever view the
// details show, so a reader sees the part and how it moved without leaving the rows.

/** The picture's grain, where the step can be read at more than one. */
function Grains({ d, view }: { d: DrillController; view: DrillGroupedView }) {
	const { messages } = useDashboards();
	const grains = view.grains ?? [];
	if (grains.length < 2) return null;
	return (
		<Choice
			name={messages.drillViews.trend}
			options={grains.map((id) => ({ id, label: messages.drillGrains[id] }))}
			chosen={view.grain}
			onPick={d.setGlanceGrain}
		/>
	);
}

/** The dates the step's value is of: its own time step's, else the tile's. */
const datesOf = (d: DrillController) => pathPeriod(d.path) ?? d.summary?.range;

const sameDates = (a: ResolvedRange | undefined, b: ResolvedRange | undefined) =>
	a !== undefined && b !== undefined && a.from === b.from && a.to === b.to;

/** What the picture is of and the dates it is of: the details beside it leave the dates to it. */
function Head({ d, said }: { d: DrillController; said: string | undefined }) {
	return (
		<div className="dd-drill-over-head">
			<h4 className="dd-drill-over-title">{said}</h4>
			{d.summary === undefined ? null : <Period summary={d.summary} range={datesOf(d)} />}
		</div>
	);
}

/** The columns under their title, then the grains and the range they cover where that is not the step's own. */
function Drawn({ d, view, name }: { d: DrillController; view: DrillGroupedView; name: string }) {
	const format = useDashboards();
	const { messages } = format;
	const said = (messages.drillOverTime ?? ENGLISH_DRILL.drillOverTime)?.(name);
	const bars = barsOf(view, d.state?.entry, format);
	return (
		<section className="dd-drill-over-time" aria-label={said}>
			<Columns
				bars={bars}
				onOpen={d.open}
				title={<Head d={d} said={said} />}
				details={messages.drillHint}
				pages={messages.drillRecordPages}
			/>
			<div className="dd-drill-over-foot">
				<Grains d={d} view={view} />
				{sameDates(view.range, datesOf(d)) ? null : (
					<TrendPeriod range={view.range} summary={d.summary} />
				)}
			</div>
		</section>
	);
}

/**
 * Why the step has no picture over time, said where one would be. Only where the side would
 * otherwise be empty: beside the tile, the tile is the picture.
 */
function None({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const tiled = useContext(TileBeside);
	const trend = d.summary?.can.trend;
	if (tiled || trend === undefined || trend.ok) return null;
	return <p className="dd-drill-over-none">{messages.drillReasons[trend.code]}</p>;
}

function Picture({ d, name }: { d: DrillController; name: string }) {
	const view = d.glance;
	if (view !== undefined) return <Drawn d={d} view={view} name={name} />;
	// Its place is held while the step, and then the step over time, are on their way.
	if (d.glanceLoading || d.status === "loading")
		return <div className="dd-drill-over-time" data-loading="" aria-hidden="true" />;
	return <None d={d} />;
}

/**
 * The step over time, drawn into the picture's side of the modal; nothing where there is no
 * such side, and Over time is one of the panel's views instead (`pictured`).
 */
export function OverTime(props: { d: DrillController; name: string }) {
	const place = useContext(DrillPicture);
	if (place === undefined || place === null) return null;
	return createPortal(<Picture {...props} />, place);
}

/** Whether the step over time is drawn beside the details, so they need no view of it. */
export const usePictured = () => useContext(DrillPicture) !== undefined;
