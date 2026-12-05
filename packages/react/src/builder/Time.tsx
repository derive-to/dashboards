import { COMPARE_BACK_MOST, type Grain } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { rangeLabel } from "../filters/days";
import { fieldOptions } from "./options";
import { Picker } from "./Picker";
import { RangeEditor } from "./RangeEditor";
import { RANGES } from "./ranges";
import { Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";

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
	const others = fieldOptions(b.meta, source, "time").filter((o) => o.id !== time.dimension);
	if (others.length === 0) return null;
	return (
		<>
			<span className="dd-form-label">{messages.timeField}</span>
			<div className="dd-form-field">
				<button
					type="button"
					className="dd-control"
					aria-label={messages.timeField}
					onClick={() => {
						setPicking(true);
					}}
				>
					{b.labelOf(time.dimension)}
				</button>
				{picking ? (
					<Picker
						options={others}
						placeholder={messages.searchOnlyFields}
						autoFocus
						onPick={(dimension) => {
							b.setTime({ dimension });
							close();
						}}
						onClose={close}
					/>
				) : null}
			</div>
		</>
	);
}

/**
 * The quick ranges and Custom, which edits a range of the widget's own below. When time is
 * broken down, a quick range also sets the grain it reads best at; a grain picked after it stays.
 */
function QuickRanges(props: { b: Builder; time: Time }) {
	const { messages } = useDashboards();
	const { b, time } = props;
	const [open, setOpen] = useState(false);
	const preset = RANGES.findIndex((r) => same(time.range, r.range));
	const custom = open || preset === -1;
	return (
		<>
			<fieldset className="dd-seg dd-seg-fill" aria-label={messages.timeRange}>
				{RANGES.map((r, i) => (
					<button
						key={messages.range(r.range)}
						type="button"
						title={messages.range(r.range)}
						aria-label={messages.range(r.range)}
						aria-pressed={!custom && preset === i}
						onClick={() => {
							setOpen(false);
							const grain = time.grain === undefined ? {} : { grain: r.grain };
							b.setTime({ range: r.range, ...grain });
						}}
					>
						{messages.shortRange(r.range)}
					</button>
				))}
				<button
					type="button"
					aria-pressed={custom}
					onClick={() => {
						setOpen(true);
					}}
				>
					{messages.customRange}
				</button>
			</fieldset>
			{custom ? (
				<RangeEditor
					range={time.range}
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
				const grain = (["total", ...GRAINS] as const).find((g) => g === e.target.value);
				if (grain !== undefined) b.setTime({ grain });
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

const PERIODS = ["previous_period", "previous_year"] as const;
const BACK_UNITS = ["day", "week", "month", "quarter", "year"] as const;
type Back = Extract<NonNullable<Time["compare"]>, object>;

/** The compare menu's choice for a time: a count of units back reads as "back". */
const choiceOf = (compare: Time["compare"]) =>
	typeof compare === "object" ? "back" : (compare ?? "none");

/** How far back a comparison reads: a count, and the unit it counts in. */
function BackFields({ b, back }: { b: Builder; back: Back }) {
	const { messages } = useDashboards();
	// What is typed, kept while it is no count yet (cleared to type another): the query keeps
	// the last whole count in range.
	const [typed, setTyped] = useState(String(back.back));
	// A count set from elsewhere (undo, a link, an agent) shows as typed, set while rendering.
	const [shown, setShown] = useState(back.back);
	if (shown !== back.back) {
		setShown(back.back);
		setTyped(String(back.back));
	}
	return (
		<>
			<input
				type="number"
				className="dd-control dd-places"
				aria-label={messages.compareBack}
				min={1}
				max={COMPARE_BACK_MOST}
				value={typed}
				onChange={(e) => {
					setTyped(e.target.value);
					const n = Number(e.target.value);
					const fits = Number.isInteger(n) && n >= 1 && n <= COMPARE_BACK_MOST;
					if (e.target.value !== "" && fits) b.setTime({ compare: { ...back, back: n } });
				}}
				onBlur={() => {
					setTyped(String(back.back));
				}}
			/>
			<select
				className="dd-control"
				aria-label={messages.unit}
				value={back.unit}
				onChange={(e) => {
					const unit = BACK_UNITS.find((u) => u === e.target.value);
					if (unit !== undefined) b.setTime({ compare: { ...back, unit } });
				}}
			>
				{BACK_UNITS.map((u) => (
					<option key={u} value={u}>
						{back.back === 1 ? messages.grains[u] : messages.units[u]}
					</option>
				))}
			</select>
		</>
	);
}

/**
 * The period the query is compared with: none, the one before, the same one a year before, or
 * the same span a count of units back.
 */
function CompareSelect({ b, time }: { b: Builder; time: Time }) {
	const { messages } = useDashboards();
	const back = typeof time.compare === "object" ? time.compare : undefined;
	return (
		<>
			<select
				className="dd-control"
				aria-label={messages.compareWith}
				value={choiceOf(time.compare)}
				onChange={(e) => {
					const picked = e.target.value;
					const compare = (["none", ...PERIODS] as const).find((p) => p === picked);
					if (compare !== undefined) b.setTime({ compare });
					else if (picked === "back") b.setTime({ compare: { back: 1, unit: "week" } });
				}}
			>
				<option value="none">{messages.compareNone}</option>
				{PERIODS.map((p) => (
					<option key={p} value={p}>
						{messages.comparePeriods[p]}
					</option>
				))}
				<option value="back">{messages.compareCustom}</option>
			</select>
			{back === undefined ? null : <BackFields b={b} back={back} />}
		</>
	);
}

/** Over time: the time field, the whole period or a time grain, the range, and any comparison. */
export function TimeSection({ b }: SectionProps) {
	const { messages, locale } = useDashboards();
	const time = b.state.query?.time;
	if (time === undefined) return null;
	const summary = [
		b.labelOf(time.dimension),
		time.grain === undefined ? messages.allTime : messages.grains[time.grain],
		rangeLabel(time.range, locale),
		...(time.compare === undefined ? [] : [messages.comparedWith(time.compare)]),
	].join(" · ");
	return (
		<Section title={messages.overTime} summary={summary}>
			<QuickRanges b={b} time={time} />
			<div className="dd-form">
				<span className="dd-form-label">{messages.breakdown}</span>
				<GrainSelect b={b} time={time} />
				<TimeField b={b} time={time} />
			</div>
			{b.state.removed === undefined ? null : (
				<p className="dd-muted">{messages.removedCalcs(b.state.removed)}</p>
			)}
			<div className="dd-form">
				<span className="dd-form-label">{messages.compareWith}</span>
				<CompareSelect b={b} time={time} />
			</div>
		</Section>
	);
}
