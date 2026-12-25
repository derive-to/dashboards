import {
	type DisplayOptionName,
	entryAliases,
	type StoredQuery,
	toWire,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { type ReactNode, useId } from "react";
import { useDashboards } from "../context";
import { ChoiceMenu } from "../filters/choice-menu";
import { Checkbox, Input } from "../primitives";
import { figureOf } from "./calc";
import {
	choosesItself,
	chosen,
	type Display,
	drawn,
	type Offer,
	offers,
	TAKES_FIGURE,
	typedFigures,
} from "./display";
import { PLACES_MOST } from "./entries";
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

/** An option's help, for a screen reader; sighted, the name says it. None when the words have none. */
function Help({ id, text }: { id: string; text: string | undefined }) {
	return text === undefined ? null : (
		<span className="dd-option-help dd-sr-only" id={id}>
			{text}
		</span>
	);
}

/**
 * A figure typed for an option that names an entry: it becomes a calc of that one number, named
 * as the option is. `said` is what its field is called: the option's own name where it stands
 * alone, else "or type a figure" beside the menu of entries.
 */
/**
 * The value a typed figure is read beside: the tile's main value, else its first measure. A
 * figure is typed as that value is written (60 for 60%), and kept in its terms (0.6 of one).
 * Its scale is known once the preview has drawn that value; until then nothing is typed.
 */
function besideOf(b: Builder): { entry: string | undefined; scale: number | undefined } {
	const query = b.state.query;
	const named = b.state.display?.["value"];
	const entry = typeof named === "string" && named !== "" ? named : query?.measures[0]?.id;
	const wire =
		query === undefined || entry === undefined ? undefined : entryAliases(query).get(entry);
	return { entry, scale: scaleOf(b, wire) };
}

/**
 * How a value is typed against how it is kept: 100 for a percent of one. Unknown until the
 * preview has drawn that same value: an answer to another measure under its alias says nothing.
 */
function scaleOf(b: Builder, wire: string | undefined): number | undefined {
	if (wire === undefined || !sameValue(b, wire)) return undefined;
	const column = b.preview.last?.answer.columns.find((c) => c.id === wire);
	return column === undefined ? undefined : column.fraction === true ? 100 : 1;
}

/**
 * Whether the last answer in gave the value under this alias as the query now asks it: the
 * entry, and every entry it reads (a calc's refs and `readsAs`), each the same.
 */
function sameValue(b: Builder, alias: string): boolean {
	const asked = b.state.query === undefined ? undefined : wireQuery(b.state.query);
	const answered = b.preview.last?.query;
	if (asked === undefined || answered === undefined) return false;
	return (
		JSON.stringify(readsOf(asked, alias, new Set())) ===
		JSON.stringify(readsOf(answered, alias, new Set()))
	);
}

/** A value's entry and the entries it reads, under their aliases, each once. */
function readsOf(query: WireQuery, alias: string, seen: Set<string>): unknown[] {
	if (seen.has(alias)) return [];
	seen.add(alias);
	const measure = query.measures.find((m) => m.id === alias);
	if (measure !== undefined) return [measure];
	const calc = query.calc?.find((c) => c.id === alias);
	if (calc === undefined) return [alias];
	const deps = [...refsIn(calc.formula), ...(calc.readsAs === undefined ? [] : [calc.readsAs])];
	return [calc, ...deps.flatMap((dep) => readsOf(query, dep, seen))];
}

/** The aliases a formula refers to, anywhere in it. */
function refsIn(node: unknown): string[] {
	if (Array.isArray(node)) return node.flatMap((n) => refsIn(n));
	if (typeof node !== "object" || node === null) return [];
	const own = "ref" in node && typeof node.ref === "string" ? [node.ref] : [];
	return [...own, ...Object.values(node).flatMap((v) => refsIn(v))];
}

/** The query that runs, or none while a part of it does not resolve. */
function wireQuery(query: StoredQuery): WireQuery | undefined {
	try {
		return toWire(query).wire;
	} catch {
		return undefined;
	}
}

/** A kept figure as it is typed: 0.57 of one as 57, never 56.99999999999999. */
const asTyped = (kept: number, scale: number) => Number((kept * scale).toPrecision(12));

function FigureInput({ b, option, said }: { b: Builder; option: string; said: string }) {
	const { messages } = useDashboards();
	const beside = besideOf(b);
	const { scale } = beside;
	const kept = figureOf(b.state, option);
	return (
		<label className="dd-row">
			{said}
			<Input
				type="number"
				className="dd-control"
				disabled={scale === undefined}
				value={kept === undefined || scale === undefined ? "" : asTyped(kept, scale)}
				onChange={(event) => {
					const typed = event.target.value;
					if (scale === undefined) return;
					b.setFigure({
						option,
						figure: typed === "" ? undefined : Number(typed) / scale,
						label: messages.figureName(labelOf(messages, option)),
						readsAs: beside.entry,
					});
				}}
			/>
		</label>
	);
}

/** The entry an option names, as the menu shows it: none while a typed figure stands in. */
function pickedEntry(b: Builder, display: Display, offer: Offer): string {
	const named = chosen(display, b.state.query, offer.name)[0] ?? "";
	return typedFigures(b.state.query).get(named) === offer.name ? "" : named;
}

/** The entries of an option's menu: a figure typed for the option is not one to pick. */
const menuOf = (b: Builder, offer: Offer) => {
	const typed = typedFigures(b.state.query);
	return offer.entries.filter((id) => typed.get(id) !== offer.name);
};

/**
 * An option that takes a typed figure, where the query has no second value to pick from: the
 * figure's field alone, under the option's own name (a target for a number of one measure).
 */
function FigureAlone({ b, offer }: OptionProps) {
	const words = useWords(offer.name);
	return (
		<div className="dd-option" title={words.text}>
			<FigureInput b={b} option={offer.name} said={words.label} />
			<Help id={words.help} text={words.text} />
		</div>
	);
}

/** One entry, or the tile's own choice; and a figure typed in its place where the option takes one. */
function EntrySelect({ b, offer, display }: OptionProps) {
	const { messages } = useDashboards();
	const words = useWords(offer.name);
	const field = useId();
	const unset = choosesItself(offer.name) ? messages.optionAutomatic : messages.optionNone;
	const figures = TAKES_FIGURE.has(offer.name);
	// The menu needs a value beside the tile's own to choose: with none, the figure stands alone.
	if (figures && menuOf(b, offer).length < 2)
		return <FigureAlone b={b} offer={offer} display={display} />;
	return (
		<div className="dd-option" title={words.text}>
			<label className="dd-option-name" htmlFor={field}>
				{words.label}
			</label>
			<Help id={words.help} text={words.text} />
			<ChoiceMenu
				id={field}
				label={words.label}
				describedBy={words.help}
				items={[
					{ id: "", label: unset },
					...menuOf(b, offer).map((id) => ({ id, label: b.entryLabel(id) })),
				]}
				// A typed figure is no entry of the menu: the menu then reads as not set.
				chosen={pickedEntry(b, display, offer)}
				onPick={(id) => {
					b.setDisplay(offer.name, id === "" ? undefined : id);
				}}
			/>
			{figures ? <FigureInput b={b} option={offer.name} said={messages.optionFigure} /> : null}
		</div>
	);
}

/** Several entries, a checkbox each in the query's order, ticked where the tile draws the entry. */
function EntryChecks({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	const on = drawn(display, b.state.query, offer.name);
	return (
		<fieldset className="dd-option" aria-describedby={words.help} title={words.text}>
			<legend className="dd-option-name">{words.label}</legend>
			<Help id={words.help} text={words.text} />
			{offer.entries.map((id) => (
				<Checkbox
					key={id}
					checked={on.includes(id)}
					onChange={(checked) => {
						b.toggleDisplay({ name: offer.name, entry: id, on: checked });
					}}
				>
					{b.entryLabel(id)}
				</Checkbox>
			))}
		</fieldset>
	);
}

/** On or off: one checkbox, its help under it. */
function Toggle({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	return (
		<div className="dd-option" title={words.text}>
			<Checkbox
				className="dd-check dd-option-name"
				describedBy={words.help}
				checked={display[offer.name] === true}
				onChange={(checked) => {
					b.setDisplay(offer.name, checked);
				}}
			>
				{words.label}
			</Checkbox>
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
		<div className="dd-option" title={words.text}>
			<label className="dd-option-name" htmlFor={field}>
				{words.label}
			</label>
			<Help id={words.help} text={words.text} />
			<Input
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

/** The trend lines a scatter draws: none, straight or smooth, one menu. */
function FitMenu({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	const { messages } = useDashboards();
	const names = messages.fitNames ?? ENGLISH_FITS;
	const field = useId();
	const value = display[offer.name];
	return (
		<div className="dd-option">
			<label className="dd-option-name" htmlFor={field}>
				{words.label}
			</label>
			<ChoiceMenu
				id={field}
				label={words.label}
				items={[
					{ id: "", label: names.off },
					{ id: "line", label: names.line },
					{ id: "smooth", label: names.smooth },
				]}
				chosen={value === "line" || value === "smooth" ? value : ""}
				onPick={(id) => {
					b.setDisplay(offer.name, id === "" ? undefined : id);
				}}
			/>
		</div>
	);
}

const ENGLISH_FITS = { off: "None", line: "Straight", smooth: "Smooth" };

/** A count of decimal places, or empty for the kit's own choice. */
function PlacesField({ b, offer, display }: OptionProps) {
	const words = useWords(offer.name);
	const { messages } = useDashboards();
	const field = useId();
	const value = display[offer.name];
	return (
		<div className="dd-option">
			<label className="dd-option-name" htmlFor={field}>
				{words.label}
			</label>
			<Input
				id={field}
				type="number"
				className="dd-control dd-places"
				min={0}
				max={PLACES_MOST}
				placeholder={messages.optionAutomatic}
				value={typeof value === "number" ? value : ""}
				onChange={(event) => {
					const text = event.target.value;
					const places = Number(text);
					if (text === "") b.setDisplay(offer.name, undefined);
					else if (Number.isInteger(places) && places >= 0 && places <= PLACES_MOST)
						b.setDisplay(offer.name, places);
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
	fit: FitMenu,
	places: PlacesField,
};

/**
 * Every display option the builder offers for this kind and query, a control each.
 */
export function DisplayOptions({ b }: { b: Builder }) {
	const offered = offers(b.state.kind, b.state.query);
	const display = b.state.display ?? {};
	return (
		<div className="dd-options">
			{offered.map((offer) => {
				const Control = CONTROLS[offer.shape];
				return <Control key={offer.name} b={b} offer={offer} display={display} />;
			})}
		</div>
	);
}
