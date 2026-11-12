import type { Grain, RelativeRange } from "@derive-dashboards/core";
import { type ReactNode, useState } from "react";
import { useDashboards } from "../context";
import { measureOptions } from "./options";
import { Picker } from "./Picker";
import type { Builder } from "./useBuilder";

export type SectionProps = { b: Builder };

/** A titled part of the builder's panel, with its add link. */
export function Section(props: { title: string; onAdd?: () => void; children: ReactNode }) {
	const { messages } = useDashboards();
	return (
		<section className="dd-builder-section">
			<header>
				<h4>{props.title}</h4>
				{props.onAdd === undefined ? null : (
					<button type="button" className="dd-link" onClick={props.onAdd}>
						{messages.add}
					</button>
				)}
			</header>
			{props.children}
		</section>
	);
}

type EntryProps = {
	label: string;
	detail?: string | undefined;
	onRemove: () => void;
	grip?: ReactNode;
	open?: boolean;
	onOpen?: () => void;
};

/** One entry: a grip when it can move, its label and a quiet detail, and remove. */
export function Entry({ label, detail, onRemove, grip, open, onOpen }: EntryProps) {
	const { messages } = useDashboards();
	return (
		<div className="dd-entry" data-open={open === true}>
			{grip}
			<button type="button" className="dd-entry-label" onClick={onOpen}>
				<b>{label}</b>
				{detail === undefined ? null : <span>{detail}</span>}
			</button>
			<button
				type="button"
				className="dd-entry-remove"
				aria-label={`${messages.remove} ${label}`}
				onClick={onRemove}
			>
				×
			</button>
		</div>
	);
}

/** A chip that shows whether it is on. */
export function Chip(props: { on: boolean; label: string; onClick: () => void; add?: boolean }) {
	return (
		<button
			type="button"
			className={props.add === true ? "dd-chip dd-chip-add" : "dd-chip"}
			aria-pressed={props.add === true ? undefined : props.on}
			onClick={props.onClick}
		>
			{props.label}
		</button>
	);
}

export function MeasureSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const [adding, setAdding] = useState(false);
	const query = b.state.query;
	const add =
		query === undefined
			? {}
			: {
					onAdd: () => {
						setAdding(true);
					},
				};
	return (
		<Section title={messages.measure} {...add}>
			{(query?.measures ?? []).map((m) => (
				<Entry
					key={m.id}
					label={b.labelOf(m.measure)}
					onRemove={() => {
						b.removeMeasure(m.id);
					}}
				/>
			))}
			{adding || query === undefined ? (
				<Picker
					options={measureOptions(b.meta)}
					placeholder={messages.searchFields}
					autoFocus
					onPick={(id) => {
						b.addMeasure(id);
						setAdding(false);
					}}
					onClose={() => {
						setAdding(false);
					}}
				/>
			) : null}
		</Section>
	);
}

const RANGES: readonly RelativeRange[] = [
	{ last: 7, unit: "day", includeCurrent: true },
	{ last: 30, unit: "day", includeCurrent: true },
	{ last: 90, unit: "day", includeCurrent: true },
	{ last: 1, unit: "year", includeCurrent: true },
];
const GRAINS: readonly Grain[] = ["day", "week", "month"];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Over time: the time field, one total or a grain, and the range. */
export function TimeSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const time = b.state.query?.time;
	if (time === undefined) return null;
	return (
		<Section title={messages.overTime}>
			<div>
				{b.labelOf(time.dimension)}
				{time.compare === undefined ? null : (
					<span className="dd-muted"> · {messages.comparedWith(time.compare)}</span>
				)}
			</div>
			<div className="dd-chips">
				<Chip
					on={time.grain === undefined}
					label={messages.allTime}
					onClick={() => {
						b.setTime({ grain: "total" });
					}}
				/>
				{GRAINS.map((g) => (
					<Chip
						key={g}
						on={time.grain === g}
						label={messages.grains[g]}
						onClick={() => {
							b.setTime({ grain: g, compare: "none" });
						}}
					/>
				))}
			</div>
			<div className="dd-chips">
				{RANGES.map((r) => (
					<Chip
						key={messages.range(r)}
						on={same(time.range, r)}
						label={messages.range(r)}
						onClick={() => {
							b.setTime({ range: r });
						}}
					/>
				))}
			</div>
		</Section>
	);
}
