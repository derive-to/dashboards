import type { Control } from "@derive-to/dashboards-core";
import { type ReactNode, useRef, useState } from "react";
import type { Held } from "../held";
import { useBar, useWords } from "./context";
import { FieldStep } from "./field-step";
import { MenuSearch, type Steps } from "./menu-search";
import { Popover } from "./popover";

// A new step takes focus at its first field, so typing and Enter keep working.
const focusStep = (node: HTMLDivElement | null) => {
	node
		?.querySelector<HTMLElement>("input, button:not(.dd-fb-back)")
		?.focus({ preventScroll: true });
};

function MenuButton({
	anchor,
	open,
	hidden,
	onClick,
}: {
	anchor: Held<HTMLButtonElement>;
	open: boolean;
	hidden: number;
	onClick: () => void;
}) {
	const words = useWords();
	const keys = useBar().options.shortcuts !== false;
	// How many filters wait in the menu, said for what it is: "+5" alone reads as nothing.
	const waiting = hidden > 0 ? words.moreFilters(hidden) : undefined;
	return (
		<button
			ref={anchor}
			type="button"
			className="dd-fb-add"
			aria-haspopup="dialog"
			aria-expanded={open}
			aria-keyshortcuts={keys ? "F" : undefined}
			aria-label={waiting === undefined ? words.filter : `${words.filter}, ${waiting}`}
			onClick={onClick}
		>
			<span className="dd-fb-add-icon" aria-hidden>
				+
			</span>
			{words.filter}
			{waiting === undefined ? null : (
				<span className="dd-fb-count" title={waiting}>
					{words.more(hidden)}
				</span>
			)}
			{keys ? <kbd aria-hidden>F</kbd> : null}
		</button>
	);
}

/**
 * The menu behind Filter and the F key: type a field, a value or both ("stat rev", "last 90"),
 * or pick a field to open its picker here. It holds every filter, set or not, so the bar can
 * show only some.
 */
export function FilterMenu({
	controls,
	open,
	setOpen,
	openChip,
	hidden,
}: {
	controls: readonly Control[];
	open: boolean;
	setOpen: (open: boolean) => void;
	openChip: (id: string) => void;
	hidden: number;
}): ReactNode {
	const words = useWords();
	const anchor = useRef<HTMLButtonElement>(null);
	const [field, setField] = useState<Control | null>(null);
	const close = () => {
		setOpen(false);
		setField(null);
	};
	const steps: Steps = { go: setField, close, openChip };
	return (
		<>
			<MenuButton
				anchor={anchor}
				open={open}
				hidden={hidden}
				onClick={() => {
					if (open) close();
					else setOpen(true);
				}}
			/>
			<Popover
				anchor={anchor}
				open={open}
				onClose={close}
				label={words.filter}
				className="dd-fb-menu-pop"
			>
				<div key={field?.id ?? ""} ref={focusStep}>
					{field === null ? (
						<MenuSearch controls={controls} steps={steps} />
					) : (
						<FieldStep field={field} steps={steps} />
					)}
				</div>
			</Popover>
		</>
	);
}
