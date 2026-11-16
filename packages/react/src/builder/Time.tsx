import type { Grain, RelativeRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { rangeLabel } from "../filters/days";
import { fieldOptions } from "./options";
import { Picker } from "./Picker";
import { RangeEditor } from "./RangeEditor";
import { Chip, Entry, Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";

const RANGES: readonly RelativeRange[] = [
	{ last: 7, unit: "day", includeCurrent: true },
	{ last: 30, unit: "day", includeCurrent: true },
	{ last: 90, unit: "day", includeCurrent: true },
	{ last: 1, unit: "year", includeCurrent: true },
];
const GRAINS: readonly Grain[] = ["hour", "day", "week", "month", "quarter", "year"];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
type Time = NonNullable<NonNullable<Builder["state"]["query"]>["time"]>;

/** The time field, changed by searching the source's other time fields. */
function TimeField({ b, time }: { b: Builder; time: Time }) {
	const { messages } = useDashboards();
	const [picking, setPicking] = useState(false);
	const source = b.state.query?.source ?? "";
	const close = () => {
		setPicking(false);
	};
	const others = fieldOptions(b.meta, source, true).filter((o) => o.id !== time.dimension);
	return (
		<>
			<button
				type="button"
				className="dd-entry-label"
				disabled={others.length === 0}
				onClick={() => {
					setPicking(true);
				}}
			>
				<b>{b.labelOf(time.dimension)}</b>
			</button>
			{picking ? (
				<Picker
					options={others}
					placeholder={messages.searchFields}
					autoFocus
					onPick={(dimension) => {
						b.setTime({ dimension });
						close();
					}}
					onClose={close}
				/>
			) : null}
		</>
	);
}

/** A row of chips where one is on. */
function ChipRow<T>(props: {
	items: readonly T[];
	label: (t: T) => string;
	on: (t: T) => boolean;
	pick: (t: T) => void;
}) {
	return (
		<div className="dd-chips">
			{props.items.map((t) => (
				<Chip
					key={props.label(t)}
					on={props.on(t)}
					label={props.label(t)}
					onClick={() => {
						props.pick(t);
					}}
				/>
			))}
		</div>
	);
}

/** The preset ranges and Custom, which edits a range of the widget's own in place. */
function RangePicker({ b, range }: { b: Builder; range: Time["range"] }) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState(false);
	const custom = open || !RANGES.some((r) => same(range, r));
	return (
		<>
			<div className="dd-chips">
				{RANGES.map((r) => (
					<Chip
						key={messages.range(r)}
						on={!custom && same(range, r)}
						label={messages.range(r)}
						onClick={() => {
							setOpen(false);
							b.setTime({ range: r });
						}}
					/>
				))}
				<Chip
					on={custom}
					label={messages.customRange}
					onClick={() => {
						setOpen(true);
					}}
				/>
			</div>
			{custom ? (
				<RangeEditor
					range={range}
					onChange={(next) => {
						b.setTime({ range: next });
					}}
				/>
			) : null}
		</>
	);
}

/** Over time: the time field, no breakdown or a grain, the range, and any comparison. */
export function TimeSection({ b }: SectionProps) {
	const { messages, locale } = useDashboards();
	const time = b.state.query?.time;
	if (time === undefined) return null;
	const summary = [
		b.labelOf(time.dimension),
		time.grain === undefined ? messages.allTime : messages.grains[time.grain],
		rangeLabel(time.range, locale),
	].join(" · ");
	const grains: readonly (Grain | "total")[] = ["total", ...GRAINS];
	return (
		<Section title={messages.overTime} summary={summary}>
			<TimeField b={b} time={time} />
			<ChipRow
				items={grains}
				label={(g) => (g === "total" ? messages.allTime : messages.grains[g])}
				on={(g) => (time.grain ?? "total") === g}
				pick={(grain) => {
					b.setTime({ grain });
				}}
			/>
			<RangePicker b={b} range={time.range} />
			{b.state.removed === undefined ? null : (
				<p className="dd-muted">{messages.removedCalcs(b.state.removed)}</p>
			)}
			{time.compare === undefined ? null : (
				<Entry
					label={messages.comparedWith(time.compare)}
					onRemove={() => {
						b.setTime({ compare: "none" });
					}}
				/>
			)}
		</Section>
	);
}
