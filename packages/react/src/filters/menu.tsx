import type { Control, Primitive } from "@derive-to/dashboards-core";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useBar, useWords } from "./context";
import { FieldStep } from "./field-step";
import { useControlValues } from "./hooks";
import { type FilterControl, isNumber } from "./logic";
import { type Known, MenuSearch, type Steps } from "./menu-search";
import { Popover } from "./popover";

/** Reads one control's values into the menu's suggestions. One per control, so hooks stay fixed. */
function Collect({
	control,
	onValues,
}: {
	control: FilterControl;
	onValues: (id: string, values: readonly Primitive[]) => void;
}) {
	const { values } = useControlValues(control);
	useEffect(() => {
		onValues(control.id, values);
	}, [control.id, values, onValues]);
	return null;
}

/** Every text filter's values, read while the menu is open, for its typed suggestions. */
function Collectors({
	controls,
	onValues,
}: {
	controls: readonly Control[];
	onValues: (id: string, values: readonly Primitive[]) => void;
}) {
	const { fields } = useBar();
	return controls
		.filter((c): c is FilterControl => c.kind === "filter" && !isNumber(c, fields))
		.map((c) => <Collect key={c.id} control={c} onValues={onValues} />);
}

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
	anchor: React.RefObject<HTMLButtonElement | null>;
	open: boolean;
	hidden: number;
	onClick: () => void;
}) {
	const words = useWords();
	const more = hidden > 0 ? words.more(hidden) : undefined;
	return (
		<button
			ref={anchor}
			type="button"
			className="dd-fb-add"
			aria-haspopup="dialog"
			aria-expanded={open}
			aria-keyshortcuts="F"
			aria-label={more === undefined ? words.filter : `${words.filter} (${more})`}
			onClick={onClick}
		>
			<span className="dd-fb-add-icon" aria-hidden>
				+
			</span>
			{words.filter}
			{more === undefined ? null : <span className="dd-fb-count">{more}</span>}
			<kbd aria-hidden>F</kbd>
		</button>
	);
}

/** The values each text filter has, as the menu reads them, for its typed suggestions. */
function useKnown() {
	const [known, setKnown] = useState<Known>({});
	const onValues = useCallback((id: string, values: readonly Primitive[]) => {
		setKnown((k) =>
			JSON.stringify(k[id]) === JSON.stringify(values) ? k : { ...k, [id]: values },
		);
	}, []);
	return [known, onValues] as const;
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
	const [known, onValues] = useKnown();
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
				onClick={() => (open ? close() : setOpen(true))}
			/>
			<Popover
				anchor={anchor}
				open={open}
				onClose={close}
				label={words.filter}
				className="dd-fb-menu-pop"
			>
				<Collectors controls={controls} onValues={onValues} />
				<div key={field?.id ?? ""} ref={focusStep}>
					{field === null ? (
						<MenuSearch controls={controls} known={known} steps={steps} />
					) : (
						<FieldStep field={field} steps={steps} />
					)}
				</div>
			</Popover>
		</>
	);
}
