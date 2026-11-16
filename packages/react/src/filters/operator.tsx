import { type KeyboardEvent, useRef, useState } from "react";
import { useOpText, useWords } from "./context";
import { canFlip, type FilterControl, isNegative, type ValuePick } from "./logic";
import { Popover } from "./popover";

const CHOICES = [false, true] as const;

/** Arrow keys, Home and End move between a menu's items, as the ARIA menu pattern asks. */
function moveInMenu(e: KeyboardEvent<HTMLDivElement>) {
	const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
	const at = items.findIndex((i) => i === document.activeElement);
	const last = items.length - 1;
	const to: Record<string, number> = {
		ArrowDown: at >= last ? 0 : at + 1,
		ArrowUp: at <= 0 ? last : at - 1,
		Home: 0,
		End: last,
	};
	const next = to[e.key];
	if (next === undefined) return;
	e.preventDefault();
	items[next]?.focus();
}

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
	const negative = isNegative(pick.op);
	return (
		<div role="menu" aria-label={label} className="dd-fb-menu" onKeyDown={moveInMenu}>
			{CHOICES.map((neg) => (
				<button
					key={String(neg)}
					type="button"
					role="menuitemradio"
					aria-checked={neg === negative}
					tabIndex={neg === negative ? 0 : -1}
					className="dd-fb-preset"
					onClick={() => {
						onChange(neg);
					}}
				>
					{opText(pick, neg)}
				</button>
			))}
		</div>
	);
}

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
	if (!canFlip(control, pick)) return <span className="dd-fb-seg dd-fb-op">{opText(pick)}</span>;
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
				<Choices
					label={control.label}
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
