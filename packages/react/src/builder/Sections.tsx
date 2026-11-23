import { createContext, type ReactNode, useContext, useState } from "react";
import { useDashboards } from "../context";
import { keptAside } from "./base";
import { measureOptions } from "./options";
import { Picker } from "./Picker";
import type { Builder } from "./useBuilder";

export type SectionProps = { b: Builder };

/**
 * Which section of the panel is open: one at a time, the others folded to a line. A section
 * may be opened to search for something to add to it (`search`), from beside the preview.
 */
export type Fold = {
	open: string | undefined;
	search: boolean;
	setOpen: (title: string | undefined, search?: boolean) => void;
};

export const OpenSection = createContext<Fold | undefined>(undefined);

/**
 * A titled part of the builder's panel, with its add link. Inside an `OpenSection`, only the open
 * one shows its parts; the rest are one line each, saying what they hold.
 */
export function Section(props: {
	title: string;
	summary?: string;
	onAdd?: () => void;
	children: ReactNode;
}) {
	const { messages } = useDashboards();
	const fold = useContext(OpenSection);
	const open = fold === undefined || fold.open === props.title;
	const { onAdd } = props;
	return (
		<section className="dd-builder-section" data-open={open}>
			<header>
				{fold === undefined ? (
					<h4>{props.title}</h4>
				) : (
					<button
						type="button"
						className="dd-section-toggle"
						aria-expanded={open}
						onClick={() => {
							fold.setOpen(open ? undefined : props.title);
						}}
					>
						<h4>{props.title}</h4>
						{open || props.summary === undefined ? null : (
							<span className="dd-section-summary">{props.summary}</span>
						)}
					</button>
				)}
				{onAdd === undefined ? null : (
					<button
						type="button"
						className="dd-link"
						onClick={() => {
							fold?.setOpen(props.title);
							onAdd();
						}}
					>
						{messages.add}
					</button>
				)}
			</header>
			{open ? props.children : null}
		</section>
	);
}

type EntryProps = {
	label: string;
	detail?: string | undefined;
	onRemove: () => void;
	grip?: ReactNode;
	open?: boolean;
	onOpen?: () => void;
};

/** One entry: a grip when it can move, its label and a quiet detail, and remove. */
export function Entry({ label, detail, onRemove, grip, open, onOpen }: EntryProps) {
	const { messages } = useDashboards();
	return (
		<div className="dd-entry" data-open={open === true}>
			{grip}
			<button type="button" className="dd-entry-label" onClick={onOpen}>
				<b>{label}</b>
				{detail === undefined ? null : <span>{detail}</span>}
			</button>
			<button
				type="button"
				className="dd-entry-remove"
				aria-label={`${messages.remove} ${label}`}
				onClick={onRemove}
			>
				×
			</button>
		</div>
	);
}

type ChipProps = {
	on: boolean;
	label: string;
	onClick: () => void;
	add?: boolean;
	/** What the chip is, a pointer away: a chart kind's line. */
	title?: string | undefined;
};

/** A chip that shows whether it is on. */
export function Chip(props: ChipProps) {
	return (
		<button
			type="button"
			className={props.add === true ? "dd-chip dd-chip-add" : "dd-chip"}
			aria-pressed={props.add === true ? undefined : props.on}
			title={props.title}
			onClick={props.onClick}
		>
			{props.label}
		</button>
	);
}

export function MeasureSection({ b }: SectionProps) {
	const { messages } = useDashboards();
	const [adding, setAdding] = useState(false);
	const query = b.state.query;
	const close = () => {
		setAdding(false);
	};
	const add =
		query === undefined
			? {}
			: {
					onAdd: () => {
						setAdding(true);
					},
				};
	return (
		<Section
			title={messages.measure}
			summary={(query?.measures ?? []).map((m) => b.labelOf(m.measure)).join(", ")}
			{...add}
		>
			{(query?.measures ?? []).map((m) => (
				<Entry
					key={m.id}
					label={b.labelOf(m.measure)}
					detail={b.measureDetail(m.measure)}
					onRemove={() => {
						b.removeMeasure(m.id);
					}}
				/>
			))}
			{adding || query === undefined ? (
				<Picker
					options={measureOptions(b.meta, query?.source, messages.startsNew)}
					placeholder={messages.searchFields}
					autoFocus
					onPick={(id) => {
						b.addMeasure(id);
						close();
					}}
					onClose={close}
				/>
			) : null}
		</Section>
	);
}

/** One plain line: what this widget has that the builder keeps but does not edit. */
export function KeptNote({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const kept = keptAside(b.state);
	if (!kept.display && kept.queries.length === 0 && kept.fields.length === 0) return null;
	return <p className="dd-builder-note">{messages.keptAside(kept)}</p>;
}
