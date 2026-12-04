import type { DurationUnit, StoredQuery } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { PLACES_MOST } from "./entries";
import { FilterList, type Target } from "./Filters";
import { measureOptions } from "./options";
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
			<input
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
const isDurationUnit = (value: string): value is DurationUnit =>
	DURATION_UNITS.some((unit) => unit === value);

/** Whether the preview reads a measure as a duration: its column there says so. */
function isDuration(b: Builder, measure: Measure): boolean {
	const at = (b.state.query?.measures ?? []).indexOf(measure);
	const column = b.preview.answer?.columns.find((c) => c.id === `m${String(at + 1)}`);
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
				<input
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
				<select
					className="dd-control"
					aria-label={messages.durationUnit}
					value={measure.durationUnit ?? ""}
					onChange={(event) => {
						const picked = event.target.value;
						b.writeMeasure(measure.id, {
							durationUnit: isDurationUnit(picked) ? picked : undefined,
						});
					}}
				>
					<option value="">{messages.optionAutomatic}</option>
					{DURATION_UNITS.map((unit) => (
						<option key={unit} value={unit}>
							{messages.durationUnits[unit]}
						</option>
					))}
				</select>
			) : null}
		</div>
	);
}

/** A measure's name and the rows it alone counts, edited in place under its entry. */
function MeasureEditor({ b, measure }: { b: Builder; measure: Measure }) {
	const { messages } = useDashboards();
	const [target, setTarget] = useState<Target>();
	return (
		<div className="dd-inline">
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
		</div>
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
				label={measure.label ?? b.labelOf(measure.measure)}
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
			{open ? <MeasureEditor b={b} measure={measure} /> : null}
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
