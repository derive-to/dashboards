import { useRef, useState } from "react";
import { useHostComponents } from "../context";
import { ChoiceMenu, RadioMenu } from "./choice-menu";
import { useOpText, useWords } from "./context";
import { canFlip, type FilterControl, isNegative, type ValuePick } from "./logic";
import { Popover } from "./popover";

const CHOICES = [false, true] as const;

/**
 * The operator as its own small menu: what it is now, and the other choice beside it. Where the
 * control cannot say "is not", it is plain text.
 */
export function OperatorMenu({
	control,
	pick,
	onChange,
}: {
	control: FilterControl;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const words = useWords();
	const opText = useOpText();
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const hostSelect = useHostComponents().Select !== undefined;
	if (!canFlip(control, pick)) return <span className="dd-fb-seg dd-fb-op">{opText(pick)}</span>;
	const items = CHOICES.map((neg) => ({ id: neg ? "not" : "is", label: opText(pick, neg) }));
	const chosen = isNegative(pick.op) ? "not" : "is";
	// A host that draws its own selects draws this one too.
	if (hostSelect)
		return (
			<ChoiceMenu
				label={words.operator(control.label, opText(pick))}
				className="dd-fb-seg dd-fb-op"
				items={items}
				chosen={chosen}
				onPick={(id) => {
					onChange(id === "not");
				}}
			/>
		);
	return (
		<>
			<button
				ref={button}
				type="button"
				className="dd-fb-seg dd-fb-op"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={words.operator(control.label, opText(pick))}
				onClick={() => {
					setOpen(!open);
				}}
			>
				{opText(pick)}
			</button>
			<Popover
				anchor={button}
				open={open}
				onClose={() => {
					setOpen(false);
				}}
				label={control.label}
				role="none"
			>
				<RadioMenu
					label={control.label}
					items={items}
					chosen={chosen}
					onPick={(id) => {
						onChange(id === "not");
						setOpen(false);
					}}
				/>
			</Popover>
		</>
	);
}

/** The same choice as two buttons, for the phone sheet, where nothing opens on top. */
export function OperatorToggle({
	control,
	pick,
	onChange,
}: {
	control: FilterControl;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const opText = useOpText();
	if (!canFlip(control, pick)) return null;
	return (
		<fieldset className="dd-fb-seg-row" aria-label={control.label}>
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
