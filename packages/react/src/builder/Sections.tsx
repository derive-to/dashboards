import { type ReactNode, useState } from "react";
import { useDashboards } from "../context";
import { keptAside } from "./base";
import { measureOptions } from "./options";
import { Picker } from "./Picker";
import type { Builder } from "./useBuilder";

export type SectionProps = { b: Builder };

/** A titled part of the builder's panel, with its add link. */
export function Section(props: { title: string; onAdd?: () => void; children: ReactNode }) {
	const { messages } = useDashboards();
	return (
		<section className="dd-builder-section">
			<header>
				<h4>{props.title}</h4>
				{props.onAdd === undefined ? null : (
					<button type="button" className="dd-link" onClick={props.onAdd}>
						{messages.add}
					</button>
				)}
			</header>
			{props.children}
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

/** A chip that shows whether it is on. */
export function Chip(props: { on: boolean; label: string; onClick: () => void; add?: boolean }) {
	return (
		<button
			type="button"
			className={props.add === true ? "dd-chip dd-chip-add" : "dd-chip"}
			aria-pressed={props.add === true ? undefined : props.on}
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
		<Section title={messages.measure} {...add}>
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
