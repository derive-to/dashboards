import { DESCRIPTION_MOST } from "@derive-to/dashboards-core";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { CalcSection } from "../builder/Calcs";
import { DisplayOptions } from "../builder/DisplayOptions";
import { OpenSection, Section } from "../builder/Sections";
import { SortSection } from "../builder/Sort";
import { CompareSelect, TimeField } from "../builder/Time";
import type { Builder } from "../builder/useBuilder";
import { CopyJson } from "../builder/WidgetBuilder";
import { useDashboards } from "../context";
import { useDashboardMotion } from "../motion";
import { Input } from "../primitives";

// Options: what the sentence does not say, in a panel from the right (the whole screen on a
// phone): the time field and a comparison, sort, calculations, how it looks, and a description.
// The builder's own sections, each in place, so each keeps the builder's rules, and folded as
// the builder folds them: one open at a time, the others a line each that says what they hold.
// Under them, in the open, the host's own controls and the chart as JSON.

/** Dates: the field the dates are read from, and the period to compare with. */
function DatesSection({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const time = b.state.query?.time;
	if (time === undefined) return null;
	const summary = [
		b.labelOf(time.dimension),
		...(time.compare === undefined ? [] : [messages.comparedWith(time.compare)]),
	].join(messages.exploreBetween);
	return (
		<Section title={messages.exploreDatesSection} summary={summary}>
			<div className="dd-form">
				<TimeField b={b} time={time} />
				<span className="dd-form-label">{messages.compareWith}</span>
				<CompareSelect b={b} time={time} />
			</div>
		</Section>
	);
}

/** How it looks: the kind's options. */
function LooksSection({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	return (
		<Section title={messages.exploreLooks}>
			<DisplayOptions b={b} />
		</Section>
	);
}

/**
 * Under the sections, and never folded: the host's own controls, then the chart as JSON. A
 * host's controls are the host's to name, so no heading of ours stands over them.
 */
function Foot({ b, extra, copies }: { b: Builder; extra: ReactNode; copies: boolean }) {
	const widget = b.widget;
	const json = copies && widget !== undefined ? <CopyJson widget={widget} /> : null;
	if (json === null && (extra === undefined || extra === null)) return null;
	return (
		<div className="dd-explore-options-foot">
			{extra}
			{json}
		</div>
	);
}

/** The line a tile shows under its title. */
function DescriptionSection({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	return (
		<Section title={messages.exploreDescription} summary={b.state.description ?? ""}>
			<Input
				aria-label={messages.exploreDescription}
				placeholder={messages.descriptionHint}
				maxLength={DESCRIPTION_MOST}
				value={b.state.description ?? ""}
				onChange={(event) => {
					b.setDescription(event.target.value);
				}}
			/>
		</Section>
	);
}

/** Opens the dialog modal as it is drawn, and closes it as it goes. */
function useModal(dialog: React.RefObject<HTMLDialogElement | null>) {
	useLayoutEffect(() => {
		const node = dialog.current;
		if (node === null) return;
		if (typeof node.showModal === "function" && !node.open) node.showModal();
		else node.setAttribute("open", "");
		node.querySelector<HTMLElement>(".dd-explore-options-close")?.focus();
		return () => {
			if (typeof node.close === "function" && node.open) node.close();
		};
	}, [dialog]);
}

/** Whether a key came from a popover of the panel's own, which closes itself. */
const fromPopover = (target: EventTarget) =>
	target instanceof Element && target.closest(".dd-fb-pop") !== null;

/** The panel itself, open while it is drawn. */
function Panel(props: { b: Builder; extra: ReactNode; copies: boolean; onClose: () => void }) {
	const { messages } = useDashboards();
	const { mode } = useDashboardMotion();
	const dialog = useRef<HTMLDialogElement>(null);
	// A press on the backdrop closes it on the click, after the browser has moved focus, so focus
	// can go back to the button; a drag out of the panel onto the backdrop does not close it.
	const pressed = useRef(false);
	const title = useId();
	const [fold, setFold] = useState<{ open: string | undefined; search: boolean }>({
		open: undefined,
		search: false,
	});
	useModal(dialog);
	const { b } = props;
	return (
		<dialog
			ref={dialog}
			className="dd-explore-options"
			data-dd-motion={mode}
			aria-labelledby={title}
			onCancel={(event) => {
				event.preventDefault();
				props.onClose();
			}}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented || fromPopover(event.target)) return;
				event.preventDefault();
				props.onClose();
			}}
			onPointerDown={(event) => {
				pressed.current = event.target === event.currentTarget;
			}}
			onClick={(event) => {
				if (pressed.current && event.target === event.currentTarget) props.onClose();
			}}
		>
			<div className="dd-explore-options-panel">
				<header className="dd-explore-options-head">
					<h3 id={title}>{messages.exploreOptions}</h3>
					<button
						type="button"
						className="dd-button dd-quiet dd-explore-options-close"
						onClick={props.onClose}
					>
						{messages.exploreClose}
					</button>
				</header>
				<OpenSection.Provider
					value={{
						...fold,
						setOpen: (open, search = false) => {
							setFold({ open, search });
						},
					}}
				>
					<DatesSection b={b} />
					<SortSection b={b} />
					<CalcSection b={b} />
					<LooksSection b={b} />
					<DescriptionSection b={b} />
				</OpenSection.Provider>
				<Foot b={b} extra={props.extra} copies={props.copies} />
			</div>
		</dialog>
	);
}

/** The Options button and the panel it opens; focus goes back to the button as it closes. */
export function OptionsButton(props: { b: Builder; extra: ReactNode; copies: boolean }) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button
				ref={button}
				type="button"
				className="dd-button dd-quiet"
				aria-haspopup="dialog"
				aria-expanded={open}
				onClick={() => {
					setOpen(true);
				}}
			>
				{messages.exploreOptions}
			</button>
			{open ? (
				<Panel
					b={props.b}
					extra={props.extra}
					copies={props.copies}
					onClose={() => {
						setOpen(false);
						button.current?.focus();
					}}
				/>
			) : null}
		</>
	);
}
