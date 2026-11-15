import type { Control } from "@derive-to/dashboards-core";
import { rangeOf, useBar, useWords, valuePickOf } from "./context";
import { PresetList } from "./dates";
import { isNumber, toggled } from "./logic";
import type { Steps } from "./menu-search";
import { NumberPicker } from "./number";
import { ValueList } from "./values";

function Back({ label, steps }: { label: string; steps: Steps }) {
	return (
		<button type="button" className="dd-fb-back" onClick={() => steps.go(null)}>
			<span aria-hidden>←</span> {label}
		</button>
	);
}

/** The menu's second step: one field's picker, with a way back. */
export function FieldStep({ field, steps }: { field: Control; steps: Steps }) {
	const words = useWords();
	const { fields, picks, setPick } = useBar();
	const back = <Back label={field.label} steps={steps} />;
	const done = (pick: Parameters<typeof setPick>[1]) => {
		setPick(field.id, pick);
		steps.close();
	};
	if (field.kind === "date_range") {
		const custom = (
			<button
				type="button"
				className="dd-fb-preset"
				onClick={() => {
					steps.close();
					steps.openChip(field.id);
				}}
			>
				{words.customRange}…
			</button>
		);
		return (
			<>
				{back}
				<PresetList control={field} pick={rangeOf(picks, field.id)} onPick={done} extra={custom} />
			</>
		);
	}
	if (field.kind !== "filter") return back;
	const pick = valuePickOf(picks, field.id);
	if (isNumber(field, fields))
		return (
			<>
				{back}
				<NumberPicker control={field} pick={pick} onPick={done} />
			</>
		);
	return (
		<ValueList
			control={field}
			pick={pick}
			before={back}
			onBack={() => steps.go(null)}
			onToggle={(v) => setPick(field.id, toggled(field, pick, v))}
			onClear={() => setPick(field.id, undefined)}
		/>
	);
}
