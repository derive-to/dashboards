import type { Format, StoredQuery } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { Input } from "../primitives";
import { isTypedFigure } from "./display";
import { FormulaEditor } from "./Formula";
import { Inline } from "./inline";
import { formulaText } from "./labels";
import { Chip, Entry, Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";

const FORMATS: readonly Format[] = ["percent", "number", "currency", "duration"];
type Calc = NonNullable<StoredQuery["calc"]>[number];

/** A calc's name and how its values read, edited in place under it. */
function CalcEditor({ b, calc, onClose }: { b: Builder; calc: Calc; onClose: () => void }) {
	const { messages } = useDashboards();
	return (
		<Inline onClose={onClose}>
			<div className="dd-formula">{formulaText(calc.formula, b.entryLabel, messages.refOf)}</div>
			<label className="dd-row">
				{messages.name}
				<Input
					className="dd-search"
					value={calc.label ?? ""}
					onChange={(event) => {
						b.updateCalc(calc.id, { label: event.target.value });
					}}
				/>
			</label>
			<div className="dd-chips">
				{messages.showsAs}
				{FORMATS.map((f) => (
					<Chip
						key={f}
						on={(calc.format ?? "number") === f}
						label={messages.formats[f]}
						onClick={() => {
							b.updateCalc(calc.id, { format: f });
						}}
					/>
				))}
			</div>
		</Inline>
	);
}

/** The presets that fit, and Formula, to add a calculation. */
function AddChips({ b, onFormula }: { b: Builder; onFormula: () => void }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-chips">
			{b.presets.map((p) => (
				<Chip
					key={p}
					add
					on={false}
					label={messages.presets[p]}
					onClick={() => {
						b.addCalc(p);
					}}
				/>
			))}
			<Chip add on={false} label={messages.formula} onClick={onFormula} />
		</div>
	);
}

/** Calculations: the ones added, each editable in place, and the presets that fit. */
export function CalcSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState<string>();
	const [writing, setWriting] = useState(false);
	// A figure typed for an option (a target) is that option's, set there: not a calculation here.
	const calcs = (b.state.query?.calc ?? []).filter((c) => !isTypedFigure(c));
	if (b.state.query === undefined) return null;
	return (
		<Section
			title={messages.calculations}
			summary={
				calcs.length === 0 ? messages.noCalculations : calcs.map((c) => c.label ?? c.id).join(", ")
			}
		>
			{calcs.map((c) => (
				<div key={c.id}>
					<Entry
						label={c.label ?? c.id}
						detail={c.format === undefined ? undefined : messages.formats[c.format]}
						open={open === c.id}
						onOpen={() => {
							setOpen(open === c.id ? undefined : c.id);
						}}
						onRemove={() => {
							b.removeCalc(c.id);
						}}
					/>
					{open === c.id ? (
						<CalcEditor
							b={b}
							calc={c}
							onClose={() => {
								setOpen(undefined);
							}}
						/>
					) : null}
				</div>
			))}
			<AddChips
				b={b}
				onFormula={() => {
					setWriting(true);
				}}
			/>
			{writing ? (
				<FormulaEditor
					b={b}
					onDone={() => {
						setWriting(false);
					}}
				/>
			) : null}
		</Section>
	);
}
