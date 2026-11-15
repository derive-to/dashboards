import type { DateRange } from "@derive-to/dashboards-core";
import { type ReactNode, useState } from "react";
import { Calendar } from "./calendar";
import { useBar, useRangeText, useWords } from "./context";
import { daysLabel, daysPick, pickedDays } from "./days";
import type { DateControl } from "./logic";

/** The date control's presets, then "each widget's own". */
export function PresetList({
	control,
	pick,
	onPick,
	extra,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r?: DateRange) => void;
	extra?: ReactNode;
}) {
	const words = useWords();
	const rangeText = useRangeText();
	const now = pick === undefined ? undefined : JSON.stringify(pick);
	return (
		<div className="dd-fb-presets dd-fb-presets-dates">
			{control.presets.map((p) => (
				<button
					key={JSON.stringify(p)}
					type="button"
					className="dd-fb-preset"
					aria-pressed={now === JSON.stringify(p)}
					onClick={() => {
						onPick(p);
					}}
				>
					{rangeText(p)}
				</button>
			))}
			<button
				type="button"
				className="dd-fb-preset dd-fb-quiet"
				aria-pressed={pick === undefined}
				onClick={() => {
					onPick();
				}}
			>
				{words.widgetDates}
			</button>
			{extra}
		</div>
	);
}

/** The days chosen so far and the zone they are read in, with Apply. */
function DaysFoot({
	days,
	pick,
	onApply,
}: {
	days: { from?: Date; to?: Date };
	pick: DateRange | undefined;
	onApply: (r: DateRange) => void;
}) {
	const words = useWords();
	const rangeText = useRangeText();
	const { timezone } = useBar();
	const zone = timezone === undefined ? words.dashboardZone : timezone.replaceAll("_", " ");
	const { from, to } = days;
	const chosen =
		from !== undefined && to !== undefined
			? daysLabel(from, to)
			: pick === undefined
				? words.pickDays
				: rangeText(pick);
	return (
		<div className="dd-fb-foot">
			<span role="status" className="dd-fb-stack">
				<span>{chosen}</span>
				<span className="dd-fb-quiet">{words.daysIn(zone)}</span>
			</span>
			<button
				type="button"
				className="dd-fb-primary"
				disabled={from === undefined || to === undefined}
				onClick={() => {
					if (from !== undefined && to !== undefined) onApply(daysPick(from, to));
				}}
			>
				{words.apply}
			</button>
		</div>
	);
}

/** Presets beside a calendar; the chosen days and the zone they are read in, below. */
export function DatePicker({
	control,
	pick,
	onPick,
	narrow,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
	narrow: boolean;
}) {
	const [initial] = useState(() => pickedDays(pick));
	const [days, setDays] = useState<{ from?: Date; to?: Date }>(initial ?? {});
	return (
		<div className="dd-fb-dates">
			<PresetList control={control} pick={pick} onPick={onPick} />
			<div className="dd-fb-dates-custom">
				<Calendar initial={initial} narrow={narrow} onChange={setDays} />
				<DaysFoot days={days} pick={pick} onApply={onPick} />
			</div>
		</div>
	);
}
