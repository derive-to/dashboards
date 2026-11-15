import { useId, useState } from "react";
import { useBar, useWords } from "./context";
import {
	type FilterControl,
	numberBounds,
	numberDraft,
	numberPresets,
	type ValuePick,
} from "./logic";

function QuickPicks({
	edges,
	unit,
	pick,
	onPick,
}: {
	edges: readonly number[];
	unit: string;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick) => void;
}) {
	const quick = numberPresets(edges, unit);
	if (quick.length === 0) return null;
	return (
		<div className="dd-fb-presets">
			{quick.map((q) => (
				<button
					key={q.label}
					type="button"
					className="dd-fb-preset"
					aria-pressed={JSON.stringify(q.pick) === JSON.stringify(pick)}
					onClick={() => {
						onPick(q.pick);
					}}
				>
					{q.label}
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
		<input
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

/** The min and max boxes, and the unit after them. */
function Bounds({
	name,
	unit,
	bounds,
	setBounds,
	apply,
	problemId,
}: {
	name: string;
	unit: string;
	bounds: BoundsState;
	setBounds: (b: BoundsState) => void;
	apply: () => void;
	problemId: string | undefined;
}) {
	const words = useWords();
	return (
		<div className="dd-fb-range">
			<Bound
				label={`${words.min} ${name}`}
				value={bounds.min}
				onChange={(min) => setBounds({ ...bounds, min })}
				onEnter={apply}
				problemId={problemId}
			/>
			<span>{words.to}</span>
			<Bound
				label={`${words.max} ${name}`}
				value={bounds.max}
				onChange={(max) => setBounds({ ...bounds, max })}
				onEnter={apply}
				problemId={problemId}
			/>
			{unit === "" ? null : <span>{unit}</span>}
		</div>
	);
}

/** A number range: quick picks from the model's buckets, or your own bounds, checked as you type. */
export function NumberPicker({
	control,
	pick,
	onPick,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick | undefined) => void;
}) {
	const words = useWords();
	const field = useBar().fields[control.id];
	const unit = field?.unit ?? "";
	const [bounds, setBounds] = useState(() => numberBounds(pick));
	const draft = numberDraft(bounds.min, bounds.max);
	const errorId = useId();
	const apply = () => {
		if (draft.problem === undefined) onPick(draft.pick);
	};
	return (
		<div className="dd-fb-number">
			<QuickPicks edges={field?.buckets ?? []} unit={unit} pick={pick} onPick={onPick} />
			<Bounds
				name={control.label.toLowerCase()}
				unit={unit}
				bounds={bounds}
				setBounds={setBounds}
				apply={apply}
				problemId={draft.problem === undefined ? undefined : errorId}
			/>
			{draft.problem === undefined ? null : (
				<p id={errorId} role="alert" className="dd-fb-error">
					{words[draft.problem]}
				</p>
			)}
			<button
				type="button"
				className="dd-fb-primary"
				disabled={draft.problem !== undefined}
				onClick={apply}
			>
				{words.apply}
			</button>
		</div>
	);
}
