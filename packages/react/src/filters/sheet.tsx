import type { Control } from "@derive-to/dashboards-core";
import { type RefObject, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useDashboards } from "../context";
import { Icon, Picker } from "./chip";
import { useBar, useSummary, useWords, valuePickOf } from "./context";
import { useDates } from "./dates-said";
import { flipped, isNumber } from "./logic";
import { OperatorToggle } from "./operator";
import { usePortalMotion } from "./portal-motion";

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), [tabindex='0']";

/** Keeps Tab and Shift+Tab inside the panel: past the last field comes the first, and back. */
function trapTab(e: KeyboardEvent, panel: HTMLElement | null) {
	const all = [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
	const first = all.at(0);
	const last = all.at(-1);
	if (first === undefined || last === undefined) return;
	const at = document.activeElement;
	if (e.shiftKey ? at === first || panel?.contains(at) !== true : at === last) {
		e.preventDefault();
		(e.shiftKey ? last : first).focus();
	}
}

/** Everything on the page but the sheet stops taking focus and pointer, until it closes. */
function inertBehind(layer: Element | null | undefined): () => void {
	const behind = [...document.body.children].filter((e) => e !== layer && !e.hasAttribute("inert"));
	for (const e of behind) e.setAttribute("inert", "");
	return () => {
		for (const e of behind) e.removeAttribute("inert");
	};
}

/**
 * While the sheet is open it is modal: the page behind is inert and does not scroll, Tab stays
 * inside, Escape closes, and focus goes back to what opened it. Picks inside it do not move focus.
 */
function useModal(
	open: boolean,
	panel: React.RefObject<HTMLDivElement | null>,
	onClose: () => void,
) {
	const close = useRef(onClose);
	useEffect(() => {
		close.current = onClose;
	}, [onClose]);
	useEffect(() => {
		if (!open) return;
		const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const overflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		const restore = inertBehind(panel.current?.closest(".dd-fb-sheet-layer"));
		panel.current?.querySelector<HTMLElement>("button")?.focus();
		const onKey = (e: KeyboardEvent) => {
			// An Escape a control in the sheet already took (a host's open list) leaves the sheet open.
			if (e.key === "Escape") {
				if (!e.defaultPrevented) close.current();
			} else if (e.key === "Tab") trapTab(e, panel.current);
		};
		document.addEventListener("keydown", onKey);
		return () => {
			document.body.style.overflow = overflow;
			document.removeEventListener("keydown", onKey);
			restore();
			previous?.focus();
		};
	}, [open, panel]);
}

/** A filter's picker inside the sheet: is or is not as two buttons, the picker, and Remove. */
function SheetPicker({
	control,
	set,
	close,
}: {
	control: Control;
	set: boolean;
	close: () => void;
}) {
	const words = useWords();
	const { fields, picks, setPick } = useBar();
	const pick = valuePickOf(picks, control.id);
	const operator = control.kind === "filter" && pick !== undefined && !isNumber(control, fields);
	return (
		<div className="dd-fb-sheet-picker">
			{operator ? (
				<OperatorToggle
					control={control}
					pick={pick}
					onChange={(neg) => {
						setPick(control.id, flipped(control, pick, neg));
					}}
				/>
			) : null}
			<Picker control={control} narrow close={close} />
			{set ? (
				<button
					type="button"
					className="dd-fb-link"
					onClick={() => {
						setPick(control.id, undefined);
					}}
				>
					{words.remove(control.label)}
				</button>
			) : null}
		</div>
	);
}

/** The sheet's title, Reset while anything is set, and Done. */
function SheetHead({
	titleId,
	onReset,
	onClose,
}: {
	titleId: string;
	onReset: () => void;
	onClose: () => void;
}) {
	const words = useWords();
	const { messages } = useDashboards();
	const { picks } = useBar();
	return (
		<div className="dd-fb-sheet-head">
			<span id={titleId} className="dd-fb-sheet-title">
				{words.filters(0)}
			</span>
			{Object.keys(picks).length === 0 ? null : (
				<button type="button" className="dd-fb-link" onClick={onReset}>
					{messages.reset}
				</button>
			)}
			<button type="button" className="dd-fb-primary" onClick={onClose}>
				{words.done}
			</button>
		</div>
	);
}

/** One filter in the sheet: a row that says its pick, and its picker inline when open. */
function SheetItem({
	control,
	open,
	setOpen,
}: {
	control: Control;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const words = useWords();
	const said = useSummary()(control);
	// A date control says the dashboard's dates here as it does in the row and on a wide screen.
	const dates = useDates(control, said);
	return (
		<div className="dd-fb-sheet-item" data-open={open || undefined}>
			<button
				type="button"
				className="dd-fb-sheet-row"
				aria-expanded={open}
				onClick={() => {
					setOpen(!open);
				}}
			>
				<Icon control={control} />
				<span className="dd-fb-sheet-label">{control.label}</span>
				<span className="dd-fb-sheet-said" data-unset={said === undefined || undefined}>
					{dates.text ?? words.anyValue}
					{dates.beside === undefined ? null : <span className="dd-fb-span">{dates.beside}</span>}
				</span>
			</button>
			{open ? (
				<SheetPicker
					control={control}
					set={said !== undefined}
					close={() => {
						setOpen(false);
					}}
				/>
			) : null}
		</div>
	);
}

/**
 * On a phone, every filter in one sheet from the bottom. A filter's picker opens inside it, one
 * at a time, never on top of it.
 */
export function Sheet({
	anchor,
	controls,
	open,
	onClose,
	expanded,
	setExpanded,
	onReset,
}: {
	anchor: RefObject<HTMLElement | null>;
	controls: readonly Control[];
	open: boolean;
	onClose: () => void;
	expanded: string | null;
	setExpanded: (id: string | null) => void;
	onReset: () => void;
}) {
	const words = useWords();
	const panel = useRef<HTMLDivElement>(null);
	const layer = useRef<HTMLDivElement>(null);
	const mode = usePortalMotion(open, anchor, layer);
	const titleId = useId();
	useModal(open, panel, onClose);
	if (!open) return null;
	return createPortal(
		<div className="dd-fb dd-fb-sheet-layer" ref={layer} data-dd-motion={mode}>
			<button type="button" className="dd-fb-backdrop" aria-label={words.done} onClick={onClose} />
			<div
				ref={panel}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="dd-fb-sheet"
			>
				<SheetHead titleId={titleId} onReset={onReset} onClose={onClose} />
				<div className="dd-fb-sheet-list">
					{controls.map((c) => (
						<SheetItem
							key={c.id}
							control={c}
							open={expanded === c.id}
							setOpen={(o) => {
								setExpanded(o ? c.id : null);
							}}
						/>
					))}
				</div>
			</div>
		</div>,
		document.body,
	);
}
