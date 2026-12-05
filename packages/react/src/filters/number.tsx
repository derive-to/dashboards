import type { Op } from "@derive-to/dashboards-core";
import { useId, useState } from "react";
import { Input } from "../primitives";
import { useBar, useWords } from "./context";
import type { FilterControl, ValuePick } from "./logic";
import {
	type NumberPreset,
	type NumberProblem,
	numberBounds,
	numberDraft,
	numberPresets,
	numberSides,
	unitText,
} from "./numbers";

function QuickPicks({
	edges,
	unit,
	ops,
	pick,
	onPick,
}: {
	edges: readonly number[];
	unit: string;
	ops: readonly Op[];
	pick: ValuePick | undefined;
	onPick: (p: ValuePick) => void;
}) {
	const words = useWords();
	const quick = numberPresets(edges, unit, ops);
	if (quick.length === 0) return null;
	const u = unitText(unit);
	const say = (q: NumberPreset) =>
		q.kind === "under"
			? words.under(q.lo, u)
			: q.kind === "between"
				? words.between(q.lo, q.hi, u)
				: words.orMore(q.hi, u);
	return (
		<div className="dd-fb-presets">
			{quick.map((q) => (
				<button
					key={q.kind}
					type="button"
					className="dd-fb-preset"
					aria-pressed={JSON.stringify(q.pick) === JSON.stringify(pick)}
					onClick={() => {
						onPick(q.pick);
					}}
				>
					{say(q)}
				</button>
			))}
		</div>
	);
}

function Bound({
	label,
	value,
	onChange,
	onEnter,
	problemId,
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
	onEnter: () => void;
	/** The id of the message that says what is wrong, while something is. */
	problemId: string | undefined;
}) {
	return (
		<Input
			className="dd-fb-input"
			inputMode="decimal"
			aria-label={label}
			aria-invalid={problemId !== undefined || undefined}
			aria-describedby={problemId}
			placeholder={label}
			value={value}
			onChange={(e) => {
				onChange(e.target.value);
			}}
			onKeyDown={(e) => {
				if (e.key === "Enter") onEnter();
			}}
		/>
	);
}

type BoundsState = { min: string; max: string };

/** The min and max boxes the control's operators allow, and the unit after them. */
function Bounds({
	name,
	unit,
	ops,
	current,
	bounds,
	setBounds,
	apply,
	problemId,
}: {
	name: string;
	unit: string;
	ops: readonly Op[];
	/** The pick's operator when it opened; an exact value stays one box. */
	current: Op | undefined;
	bounds: BoundsState;
	setBounds: (b: BoundsState) => void;
	apply: () => void;
	problemId: string | undefined;
}) {
	const words = useWords();
	const sides = numberSides(ops, current);
	const box = (side: "min" | "max") => (
		<Bound
			label={`${sides.exact ? words.value : words[side]} ${name}`}
			value={bounds[side]}
			onChange={(v) => {
				setBounds({ ...bounds, [side]: v });
			}}
			onEnter={apply}
			problemId={problemId}
		/>
	);
	return (
		<div className="dd-fb-range">
			{sides.min || sides.exact ? box("min") : null}
			{sides.min && sides.max ? <span>{words.to}</span> : null}
			{sides.max ? box("max") : null}
			{unit === "" ? null : <span>{unit}</span>}
		</div>
	);
}

/** What is wrong with the typed bounds, if anything, and Apply. */
function NumberFoot({
	problem,
	errorId,
	apply,
}: {
	problem: NumberProblem | undefined;
	errorId: string;
	apply: () => void;
}) {
	const words = useWords();
	return (
		<>
			{problem === undefined ? null : (
				<p id={errorId} role="alert" className="dd-fb-error">
					{words[problem]}
				</p>
			)}
			<button
				type="button"
				className="dd-fb-primary"
				disabled={problem !== undefined}
				onClick={apply}
			>
				{words.apply}
			</button>
		</>
	);
}

/**
 * A number range: quick picks from the model's buckets, or your own bounds, checked as you type.
 * Only finite numbers apply, and only with operators the control allows; an edited bound keeps
 * the comparison it had where the control allows it (a "> 2" changed to 3 stays strict).
 */
export function NumberPicker({
	control,
	pick,
	onPick,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick | undefined) => void;
}) {
	const field = useBar().fields[control.id];
	const unit = field?.unit ?? "";
	const [bounds, setBounds] = useState(() => numberBounds(pick));
	const draft = numberDraft(bounds.min, bounds.max, control.ops, pick?.op);
	const errorId = useId();
	const apply = () => {
		if (draft.problem !== undefined) return;
		onPick(draft.pick);
	};
	return (
		<div className="dd-fb-number">
			<QuickPicks
				edges={field?.buckets ?? []}
				unit={unit}
				ops={control.ops}
				pick={pick}
				onPick={onPick}
			/>
			<Bounds
				name={control.label.toLowerCase()}
				unit={unit}
				ops={control.ops}
				current={pick?.op}
				bounds={bounds}
				setBounds={setBounds}
				apply={apply}
				problemId={draft.problem === undefined ? undefined : errorId}
			/>
			<NumberFoot problem={draft.problem} errorId={errorId} apply={apply} />
		</div>
	);
}
