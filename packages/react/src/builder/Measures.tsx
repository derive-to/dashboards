import type { DurationUnit, StoredQuery } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { ChoiceMenu } from "../filters/choice-menu";
import { Input } from "../primitives";
import { PLACES_MOST } from "./entries";
import { FilterList, type Target } from "./Filters";
import { Inline } from "./inline";
import { sourceIn } from "./labels";
import { measureOptions, statisticsOf } from "./options";
import { Picker } from "./Picker";
import { Entry, Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";

type Measure = StoredQuery["measures"][number];

/** The keys that move a measure, and by how much. */
const STEPS: Record<string, number | undefined> = { ArrowUp: -1, ArrowDown: 1 };

/** The longest name a measure is given: a column heading, never a sentence. */
const NAME_MOST = 80;

/** A measure's own name on the tile; empty goes back to its field's. */
function NameInput({ b, measure }: { b: Builder; measure: Measure }) {
	const { messages } = useDashboards();
	return (
		<label className="dd-row">
			<Input
				type="text"
				className="dd-control dd-grow"
				aria-label={messages.entryName}
				maxLength={NAME_MOST}
				placeholder={b.labelOf(measure.measure)}
				value={measure.label ?? ""}
				onChange={(event) => {
					b.renameMeasure(measure.id, event.target.value);
				}}
			/>
		</label>
	);
}

const DURATION_UNITS: readonly DurationUnit[] = ["day", "hour", "minute", "second"];

/** Whether the preview reads a measure as a duration: its column there says so. */
function isDuration(b: Builder, measure: Measure): boolean {
	const at = (b.state.query?.measures ?? []).indexOf(measure);
	const column = b.preview.last?.answer.columns.find((c) => c.id === `m${String(at + 1)}`);
	// A unit already picked stays in sight while the preview reads again or is refused.
	return column?.format === "duration" || measure.durationUnit !== undefined;
}

/** How a measure's values are written: its decimal places and, for a duration, its unit. */
function Written({ b, measure }: { b: Builder; measure: Measure }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-row">
			<label className="dd-row">
				{messages.places}
				<Input
					type="number"
					className="dd-control dd-places"
					min={0}
					max={PLACES_MOST}
					placeholder={messages.optionAutomatic}
					value={measure.places ?? ""}
					onChange={(event) => {
						const typed = event.target.value;
						b.writeMeasure(measure.id, { places: typed === "" ? undefined : Number(typed) });
					}}
				/>
			</label>
			{isDuration(b, measure) ? (
				<ChoiceMenu
					label={messages.durationUnit}
					items={[
						{ id: "", label: messages.optionAutomatic },
						...DURATION_UNITS.map((unit) => ({ id: unit, label: messages.durationUnits[unit] })),
					]}
					chosen={measure.durationUnit ?? ""}
					onPick={(picked) => {
						b.writeMeasure(measure.id, { durationUnit: picked === "" ? undefined : picked });
					}}
				/>
			) : null}
		</div>
	);
}

/** A measure's name and the rows it alone counts, edited in place under its entry. */
function MeasureEditor({
	b,
	measure,
	onClose,
}: {
	b: Builder;
	measure: Measure;
	onClose: () => void;
}) {
	const { messages } = useDashboards();
	const [target, setTarget] = useState<Target>();
	return (
		<Inline onClose={onClose}>
			<NameInput b={b} measure={measure} />
			<Written b={b} measure={measure} />
			<FilterList b={b} scope={{ measure: measure.id }} target={target} setTarget={setTarget} />
			{target === undefined ? (
				<button
					type="button"
					className="dd-link"
					onClick={() => {
						setTarget({});
					}}
				>
					{messages.measureNarrow}
				</button>
			) : null}
		</Inline>
	);
}

type RowProps = {
	b: Builder;
	measure: Measure;
	index: number;
	/** More than one measure: this one can move. */
	moves: boolean;
	open: boolean;
	onOpen: () => void;
	onDrag: () => void;
	onDrop: () => void;
};

/**
 * A measure's statistic, where its quantity has several (Average, Median, P90), as one menu
 * beside its name. A measure of one statistic shows none.
 */
function StatisticMenu({ b, measure }: { b: Builder; measure: Measure }) {
	const { messages } = useDashboards();
	const source = sourceIn(b.meta, b.state.query?.source ?? "");
	const statistics = source === undefined ? [] : statisticsOf(source, measure.measure);
	if (statistics.length < 2) return null;
	return (
		<ChoiceMenu
			label={messages.statistic}
			className="dd-control dd-statistic"
			items={statistics.map((s) => ({ id: s.id, label: s.quantity?.statistic ?? s.label }))}
			chosen={measure.measure}
			onPick={(member) => {
				b.setStatistic(measure.id, member);
			}}
		/>
	);
}

/** A measure's name: the person's own, else its quantity's where a menu says the statistic. */
function measureName(b: Builder, measure: Measure): string {
	if (measure.label !== undefined) return measure.label;
	const source = sourceIn(b.meta, b.state.query?.source ?? "");
	const statistics = source === undefined ? [] : statisticsOf(source, measure.measure);
	const quantity = statistics.length < 2 ? undefined : statistics[0]?.quantity?.label;
	return quantity ?? b.labelOf(measure.measure);
}

/** One measure: its name, a grip to move it among several, and its editor when open. */
function MeasureRow({ b, measure, index, moves, open, onOpen, onDrag, onDrop }: RowProps) {
	const { messages } = useDashboards();
	const grip = moves ? (
		<button
			type="button"
			className="dd-grip"
			draggable
			aria-label={messages.reorder}
			onDragStart={onDrag}
			onKeyDown={(event) => {
				const step = STEPS[event.key];
				if (step === undefined) return;
				event.preventDefault();
				b.moveMeasure(measure.id, index + step);
			}}
		>
			⋮⋮
		</button>
	) : undefined;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a drop target for the grip's pointer drag; the grip itself moves by arrow keys.
		<div
			onDragOver={(event) => {
				event.preventDefault();
			}}
			onDrop={onDrop}
		>
			<Entry
				label={measureName(b, measure)}
				control={<StatisticMenu b={b} measure={measure} />}
				detail={
					measure.filter === undefined ? b.measureDetail(measure.measure) : messages.measureFiltered
				}
				open={open}
				onOpen={onOpen}
				onRemove={() => {
					b.removeMeasure(measure.id);
				}}
				grip={grip}
			/>
			{open ? <MeasureEditor b={b} measure={measure} onClose={onOpen} /> : null}
		</div>
	);
}

/** The measures: search to add one; open one to name it or narrow what it counts; drag to reorder. */
export function MeasureSection({ b, extra }: SectionProps) {
	const { messages } = useDashboards();
	const [adding, setAdding] = useState(false);
	const [open, setOpen] = useState<string>();
	const [dragged, setDragged] = useState<string>();
	const query = b.state.query;
	const measures = query?.measures ?? [];
	const close = () => {
		setAdding(false);
	};
	const add =
		query === undefined
			? {}
			: {
					onAdd: () => {
						setAdding(true);
					},
				};
	return (
		<Section
			title={messages.measure}
			summary={measures.map((m) => m.label ?? b.labelOf(m.measure)).join(", ")}
			{...add}
		>
			{measures.map((m, i) => (
				<MeasureRow
					key={m.id}
					b={b}
					measure={m}
					index={i}
					moves={measures.length > 1}
					open={open === m.id}
					onOpen={() => {
						setOpen(open === m.id ? undefined : m.id);
					}}
					onDrag={() => {
						setDragged(m.id);
					}}
					onDrop={() => {
						if (dragged !== undefined) b.moveMeasure(dragged, i);
						setDragged(undefined);
					}}
				/>
			))}
			{adding || query === undefined ? (
				<Picker
					options={measureOptions(b.meta, query?.source, messages.startsNew)}
					placeholder={messages.searchFields}
					autoFocus
					onPick={(id) => {
						b.addMeasure(id);
						close();
					}}
					onClose={close}
				/>
			) : null}
			{extra}
		</Section>
	);
}
