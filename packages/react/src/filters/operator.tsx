import { useRef, useState } from "react";
import { useOpText, useWords } from "./context";
import { isNegative, type ValuePick } from "./logic";
import { Popover } from "./popover";

const CHOICES = [false, true] as const;

function Choices({
	label,
	pick,
	onChange,
}: {
	label: string;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const opText = useOpText();
	return (
		<div role="menu" aria-label={label} className="dd-fb-menu">
			{CHOICES.map((neg) => (
				<button
					key={String(neg)}
					type="button"
					role="menuitemradio"
					aria-checked={neg === isNegative(pick.op)}
					className="dd-fb-preset"
					onClick={() => onChange(neg)}
				>
					{opText(pick, neg)}
				</button>
			))}
		</div>
	);
}

/** The operator as its own small menu: what it is now, and the other choice beside it. */
export function OperatorMenu({
	label,
	pick,
	onChange,
}: {
	label: string;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const words = useWords();
	const opText = useOpText();
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button
				ref={button}
				type="button"
				className="dd-fb-seg dd-fb-op"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={words.operator(label, opText(pick))}
				onClick={() => {
					setOpen(!open);
				}}
			>
				{opText(pick)}
			</button>
			<Popover anchor={button} open={open} onClose={() => setOpen(false)} label={label}>
				<Choices
					label={label}
					pick={pick}
					onChange={(neg) => {
						onChange(neg);
						setOpen(false);
					}}
				/>
			</Popover>
		</>
	);
}

/** The same choice as two buttons, for the phone sheet, where nothing opens on top. */
export function OperatorToggle({
	label,
	pick,
	onChange,
}: {
	label: string;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const opText = useOpText();
	return (
		<fieldset className="dd-fb-seg-row" aria-label={label}>
			{CHOICES.map((neg) => (
				<button
					key={String(neg)}
					type="button"
					aria-pressed={isNegative(pick.op) === neg}
					className="dd-fb-preset"
					onClick={() => {
						onChange(neg);
					}}
				>
					{opText(pick, neg)}
				</button>
			))}
		</fieldset>
	);
}
