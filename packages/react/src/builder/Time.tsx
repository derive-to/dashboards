import type { Grain, RelativeRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { rangeLabel } from "../filters/days";
import { fieldOptions } from "./options";
import { Picker } from "./Picker";
import { RangeEditor } from "./RangeEditor";
import { Entry, Section, type SectionProps } from "./Sections";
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
				className="dd-control"
				aria-label={messages.timeField}
				disabled={others.length === 0}
				onClick={() => {
					setPicking(true);
				}}
			>
				{b.labelOf(time.dimension)}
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

/** The preset ranges and Custom, which edits a range of the widget's own in place below. */
function RangeSelect({ b, range }: { b: Builder; range: Time["range"] }) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState(false);
	const preset = RANGES.findIndex((r) => same(range, r));
	const custom = open || preset === -1;
	return (
		<>
			<select
				className="dd-control"
				aria-label={messages.timeRange}
				value={custom ? "custom" : String(preset)}
				onChange={(e) => {
					const r = RANGES[Number(e.target.value)];
					setOpen(r === undefined);
					if (r !== undefined) b.setTime({ range: r });
				}}
			>
				{RANGES.map((r, i) => (
					<option key={messages.range(r)} value={String(i)}>
						{messages.range(r)}
					</option>
				))}
				<option value="custom">{messages.customRange}</option>
			</select>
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

/** How time splits: not at all, or by a grain. */
function GrainSelect({ b, time }: { b: Builder; time: Time }) {
	const { messages, locale } = useDashboards();
	// The grains are words for sentences ("per week"); a menu starts each with a capital.
	const title = (w: string) => w.charAt(0).toLocaleUpperCase(locale) + w.slice(1);
	return (
		<select
			className="dd-control"
			aria-label={messages.breakdown}
			value={time.grain ?? "total"}
			onChange={(e) => {
				b.setTime({ grain: e.target.value as Grain | "total" });
			}}
		>
			{(["total", ...GRAINS] as const).map((g) => (
				<option key={g} value={g}>
					{title(g === "total" ? messages.allTime : messages.grains[g])}
				</option>
			))}
		</select>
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
	return (
		<Section title={messages.overTime} summary={summary}>
			<div className="dd-form">
				<span className="dd-form-label">{messages.timeField}</span>
				<div className="dd-form-field">
					<TimeField b={b} time={time} />
				</div>
				<span className="dd-form-label">{messages.breakdown}</span>
				<GrainSelect b={b} time={time} />
				<span className="dd-form-label">{messages.timeRange}</span>
				<RangeSelect b={b} range={time.range} />
			</div>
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
