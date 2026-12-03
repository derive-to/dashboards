import type { DisplayOptionName } from "@derive-to/dashboards-core";
import { type ReactNode, useId } from "react";
import { useDashboards } from "../context";
import { figureOf } from "./calc";
import {
	choosesItself,
	chosen,
	type Display,
	drawn,
	hasOwnOptions,
	type Offer,
	offers,
} from "./display";
import type { Builder } from "./useBuilder";
import { type BuilderMessages, ENGLISH_BUILDER } from "./words";

// The tile's look in the builder's Options section: one real form control per display option
// the kind takes, each named and described, in the order Tab reaches them. A change redraws the
// preview from the widget itself; the query is untouched, so nothing is asked again.

type OptionProps = { b: Builder; offer: Offer; display: Display };

/** Whether a name is one of the options the words name, so it may look them up. */
const isOptionName = (name: string): name is DisplayOptionName =>
	Object.hasOwn(ENGLISH_BUILDER.optionNames, name);

/**
 * An option's name and its quiet line of help, which the control is described by. A host's
 * words may name only some options, since they replace the whole map: the others keep their
 * English words, and an option no words name is called by its own name.
 */
function useWords(name: string) {
	const { messages } = useDashboards();
	const help = useId();
	if (!isOptionName(name)) return { label: name, help, text: undefined };
	const text = messages.optionHelp[name] ?? ENGLISH_BUILDER.optionHelp[name];
	return { label: labelOf(messages, name), help, text };
}

/** An option's short name in the host's words, in English where they leave it out, else its own name. */
function labelOf(messages: Pick<BuilderMessages, "optionNames">, name: string): string {
	if (!isOptionName(name)) return name;
	return messages.optionNames[name] ?? ENGLISH_BUILDER.optionNames[name] ?? name;
}

/**
 * What the last change cleared: an option whose entry left the query, or that the new kind does
 * not take, is gone from Options, so one line beside the preview says which. Its region is
 * always there, empty until then, so a screen reader hears the line as it comes.
 */
export function ClearedOptions({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const names = b.state.dropped;
	return (
		<div className="dd-builder-said" role="status">
			{names === undefined ? null : (
				<p className="dd-builder-note">
					{messages.optionsCleared(names.map((name) => labelOf(messages, name)))}
				</p>
			)}
		</div>
	);
}

/** The quiet line under an option's name; none when the words have no help for it. */
function Help({ id, text }: { id: string; text: string | undefined }) {
	return text === undefined ? null : (
		<span className="dd-option-help" id={id}>
			{text}
		</span>
	);
}

/** The options whose entry may be a figure typed in place: a goal is a number, not a formula. */
const TAKES_FIGURE = new Set(["target"]);

/** A figure typed for an option that names an entry: it becomes a calc of that one number. */
function FigureInput({ b, option, label }: { b: Builder; option: string; label: string }) {
	const { messages } = useDashboards();
	const named = b.state.display?.[option];
	const figure = figureOf(b.state.query, typeof named === "string" ? named : undefined);
	return (
		<label className="dd-row">
			{messages.optionFigure}
			<input
				type="number"
				className="dd-control"
				value={figure ?? ""}
				onChange={(event) => {
					const typed = event.target.value;
					b.setFigure({
						option,
						figure: typed === "" ? undefined : Number(typed),
						label: messages.figureName(label),
					});
				}}
			/>
		</label>
	);
}

/** One entry, or the tile's own choice. */
function EntrySelect({ b, offer, display }: OptionProps) {
	const { messages } = useDashboards();
	const words = useWords(offer.name);
	const field = useId();
	const unset = choosesItself(offer.name) ? messages.optionAutomatic : messages.optionNone;
	return (
		<div className="dd-option">
			<label className="dd-option-name" htmlFor={field}>
				{words.label}
			</label>
			<Help id={words.help} text={words.text} />
			<select
				id={field}
				className="dd-control"
				aria-describedby={words.help}
				value={chosen(display, b.state.query, offer.name)[0] ?? ""}
				onChange={(event) => {
					b.setDisplay(offer.name, event.target.value === "" ? undefined : event.target.value);
				}}
			>
				<option value="">{unset}</option>
				{offer.entries.map((id) => (
					<option key={id} value={id}>
						{b.entryLabel(id)}
					</option>
				))}
			</select>
			{TAKES_FIGURE.has(offer.name) ? (
				<FigureInput b={b} option={offer.name} label={words.label} />
			) : null}
		</div>
	);
}

/** Several entries, a checkbox each in the query's order, ticked where the tile draws the entry. */
function EntryChecks({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	const on = drawn(display, b.state.query, offer.name);
	return (
		<fieldset className="dd-option" aria-describedby={words.help}>
			<legend className="dd-option-name">{words.label}</legend>
			<Help id={words.help} text={words.text} />
			{offer.entries.map((id) => (
				<label key={id} className="dd-check">
					<input
						type="checkbox"
						checked={on.includes(id)}
						onChange={(event) => {
							b.toggleDisplay({ name: offer.name, entry: id, on: event.target.checked });
						}}
					/>
					{b.entryLabel(id)}
				</label>
			))}
		</fieldset>
	);
}

/** On or off: one checkbox, its help under it. */
function Toggle({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	return (
		<div className="dd-option">
			<label className="dd-check dd-option-name">
				<input
					type="checkbox"
					aria-describedby={words.help}
					checked={display[offer.name] === true}
					onChange={(event) => {
						b.setDisplay(offer.name, event.target.checked);
					}}
				/>
				{words.label}
			</label>
			<Help id={words.help} text={words.text} />
		</div>
	);
}

/**
 * A line of text, saved trimmed when it changes (on leaving the field or on Enter), so a space
 * typed between words is not trimmed away mid-word. A saved value redraws the field.
 */
function TextField({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	const field = useId();
	const value = display[offer.name];
	const saved = typeof value === "string" ? value : "";
	const save = (text: string) => {
		if (text.trim() !== saved) b.setDisplay(offer.name, text);
	};
	return (
		<div className="dd-option">
			<label className="dd-option-name" htmlFor={field}>
				{words.label}
			</label>
			<Help id={words.help} text={words.text} />
			<input
				key={saved}
				id={field}
				type="text"
				className="dd-control"
				aria-describedby={words.help}
				defaultValue={saved}
				onBlur={(event) => {
					save(event.target.value);
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") save(event.currentTarget.value);
				}}
			/>
		</div>
	);
}

const CONTROLS: Record<Offer["shape"], (props: OptionProps) => ReactNode> = {
	entry: EntrySelect,
	entries: EntryChecks,
	boolean: Toggle,
	text: TextField,
};

/**
 * Every display option the builder offers for this kind and query, a control each. A kind with
 * none of its own says so, then offers the two every kind has.
 */
export function DisplayOptions({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const offered = offers(b.state.kind, b.state.query);
	const display = b.state.display ?? {};
	return (
		<div className="dd-options">
			{hasOwnOptions(b.state.kind) ? null : (
				<p className="dd-builder-note">{messages.nothingToSet}</p>
			)}
			{offered.map((offer) => {
				const Control = CONTROLS[offer.shape];
				return <Control key={offer.name} b={b} offer={offer} display={display} />;
			})}
		</div>
	);
}
