import { useEffect, useRef, useState } from "react";
import { useDashboards } from "../context";
import { Input } from "../primitives";
import { typedFigures } from "./display";
import { Actions } from "./FilterEditor";
import { parseFormula } from "./formula-parse";
import { Inline } from "./inline";
import type { Builder } from "./useBuilder";

/** The names a formula can use: the widget's measures and calcs, by their labels. */
function namesOf(b: Builder) {
	const query = b.state.query;
	const entries = [
		...(query?.measures ?? []).map((m) => m.id),
		// A figure typed for an option is not an entry to build on: it goes when the option does.
		...(query?.calc ?? []).map((c) => c.id).filter((id) => !typedFigures(query).has(id)),
	];
	return entries.map((id) => ({ id, label: b.entryLabel(id) }));
}

/** What the formula uses, or what is wrong with it. */
function FormulaNote(props: {
	b: Builder;
	parsed: ReturnType<typeof parseFormula>;
	empty: boolean;
}) {
	const { messages } = useDashboards();
	const { parsed } = props;
	if (parsed.ok)
		return (
			<p className="dd-builder-note">
				{messages.formulaUses(parsed.uses.map((id) => props.b.entryLabel(id)))}
			</p>
		);
	return (
		<p className={props.empty ? "dd-builder-note" : "dd-builder-error"}>
			{messages.formulaProblem(parsed.problem)}
		</p>
	);
}

/** A calculation of your own: its name, and a formula over the widget's measures, read as you type. */
export function FormulaEditor({ b, onDone }: { b: Builder; onDone: () => void }) {
	const { messages } = useDashboards();
	const [label, setLabel] = useState("");
	const [text, setText] = useState("");
	// Opened from "+ Formula": the name is the first thing to write.
	const name = useRef<HTMLInputElement>(null);
	useEffect(() => {
		name.current?.focus();
	}, []);
	const names = namesOf(b);
	const parsed = parseFormula(text, names);
	const ready = parsed.ok && label.trim() !== "";
	return (
		<Inline onClose={onDone}>
			<label className="dd-row">
				{messages.name}
				<Input
					ref={name}
					className="dd-search"
					value={label}
					onChange={(e) => {
						setLabel(e.target.value);
					}}
				/>
			</label>
			<label className="dd-row">
				=
				<Input
					className="dd-search"
					aria-label={messages.formula}
					aria-invalid={!parsed.ok && text !== ""}
					value={text}
					onChange={(e) => {
						setText(e.target.value);
					}}
				/>
			</label>
			<FormulaNote b={b} parsed={parsed} empty={text === ""} />
			<Actions
				ready={ready}
				label={messages.addCalculation}
				onCancel={onDone}
				onAdd={() => {
					if (!parsed.ok) return;
					b.addFormula({ label: label.trim(), formula: parsed.formula });
					onDone();
				}}
			/>
		</Inline>
	);
}
