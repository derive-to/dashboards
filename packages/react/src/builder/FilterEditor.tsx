import type { Op, Primitive } from "@derive-to/dashboards-core";
import { useState } from "react";
import { isNumberType } from "../columns";
import { useDashboards } from "../context";
import { Input } from "../primitives";
import { Inline } from "./inline";
import { fieldOptions } from "./options";
import { Chip } from "./Sections";
import type { Builder } from "./useBuilder";
import { ValuePicker } from "./Values";

/** The operators a field's type has, in the order the editor offers them. */
const OPS: Record<string, readonly Op[]> = {
	string: ["in", "notIn", "contains", "notContains", "startsWith", "notSet", "set"],
	number: ["in", "notIn", "gt", "gte", "lt", "lte", "between", "notSet", "set"],
	boolean: ["in", "notIn", "notSet", "set"],
};
const PICKS: ReadonlySet<Op> = new Set<Op>(["in", "notIn"]);
const TEXT: ReadonlySet<Op> = new Set<Op>(["contains", "notContains", "startsWith"]);
const NUMBER: ReadonlySet<Op> = new Set<Op>(["gt", "gte", "lt", "lte"]);

/** A field's type for its operators (string, number or boolean), from the fields it can filter by. */
function typeOf(b: Builder, member: string): string {
	const source = b.state.query?.source ?? "";
	const type = fieldOptions(b.meta, source).find((o) => o.id === member)?.hint ?? "string";
	return isNumberType(type) ? "number" : type;
}

/** Typed numbers, `count` of them, or undefined when one is missing or not a number. */
function numbersOf(typed: readonly string[], count: number): number[] | undefined {
	const numbers = typed.slice(0, count).map((t) => (t.trim() === "" ? Number.NaN : Number(t)));
	return numbers.length === count && numbers.every((n) => Number.isFinite(n)) ? numbers : undefined;
}

const textOf = (typed: readonly string[]) =>
	typed[0] === undefined || typed[0] === "" ? undefined : [typed[0]];
/** Between's two ends, low first; undefined when they are the other way round. */
const ordered = (pair: number[] | undefined) =>
	pair === undefined || (pair[0] ?? 0) > (pair[1] ?? 0) ? undefined : pair;

/** The values an operator needs, from what was typed or picked; undefined while incomplete. */
function valuesFor(
	op: Op,
	picked: readonly Primitive[],
	typed: readonly string[],
): Primitive[] | undefined {
	if (op === "set" || op === "notSet") return [];
	if (PICKS.has(op)) return picked.length === 0 ? undefined : [...picked];
	if (TEXT.has(op)) return textOf(typed);
	return op === "between" ? ordered(numbersOf(typed, 2)) : numbersOf(typed, 1);
}

/** The input an operator reads: picked values, one text, one number, or two numbers. */
function Inputs(props: {
	member: string;
	op: Op;
	picked: readonly Primitive[];
	onToggle: (v: Primitive) => void;
	typed: readonly string[];
	onType: (i: number, text: string) => void;
}) {
	const { messages } = useDashboards();
	const { op } = props;
	if (PICKS.has(op))
		return <ValuePicker member={props.member} chosen={props.picked} onToggle={props.onToggle} />;
	if (op === "set" || op === "notSet") return null;
	const box = (i: number, type: "text" | "number") => (
		<Input
			type={type}
			aria-label={i === 0 ? messages.value : messages.rangeTo}
			value={props.typed[i] ?? ""}
			onChange={(e) => {
				props.onType(i, e.target.value);
			}}
		/>
	);
	if (TEXT.has(op)) return <div className="dd-range-row">{box(0, "text")}</div>;
	if (NUMBER.has(op)) return <div className="dd-range-row">{box(0, "number")}</div>;
	return (
		<div className="dd-range-row">
			{box(0, "number")} {messages.rangeTo} {box(1, "number")}
		</div>
	);
}

/** Cancel, and the button that adds what the editor holds once it is complete. */
export function Actions(props: {
	ready: boolean;
	label?: string;
	onCancel: () => void;
	onAdd: () => void;
}) {
	const { messages } = useDashboards();
	return (
		<div className="dd-row">
			<button type="button" className="dd-button" onClick={props.onCancel}>
				{messages.cancel}
			</button>
			<button
				type="button"
				className="dd-button dd-primary"
				disabled={!props.ready}
				onClick={props.onAdd}
			>
				{props.label ?? messages.addFilter}
			</button>
		</div>
	);
}

/** The operators a field offers, one on. */
function OpChips(props: { ops: readonly Op[]; on: Op; pick: (op: Op) => void }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-chips">
			{props.ops.map((o) => (
				<Chip
					key={o}
					on={props.on === o}
					label={messages.ops[o]}
					onClick={() => {
						props.pick(o);
					}}
				/>
			))}
		</div>
	);
}

type Editing = { id: string; op: Op; values: readonly Primitive[] };

/** The operator the editor offers for one it does not: "equals" is "is" with one value. */
const OFFERED: Partial<Record<Op, Op>> = { equals: "in", notEquals: "notIn" };

/** What the editor opens on: a condition's own test where it edits one the field can take, else "is" and nothing. */
function startOf(ops: readonly Op[], editing: Editing | undefined) {
	const op = editing === undefined ? undefined : (OFFERED[editing.op] ?? editing.op);
	if (editing === undefined || op === undefined || !ops.includes(op))
		return { op: "in" as Op, picked: [], typed: [] };
	const picks = PICKS.has(op);
	return {
		op,
		picked: picks ? editing.values : [],
		typed: picks ? [] : editing.values.map(String),
	};
}

/** Where a new condition goes: a group, a measure's own filter, around the whole filter. */
function whereOf(props: { group?: string; measure?: string; around?: boolean }) {
	return {
		...(props.group === undefined ? {} : { group: props.group }),
		...(props.measure === undefined ? {} : { measure: props.measure }),
		...(props.around === true ? { around: true } : {}),
	};
}

/** A new condition on `member`: the operators its type has, and what each one reads. */
export function FilterEditor(props: {
	b: Builder;
	member: string;
	group?: string;
	/** The measure whose own filter the condition joins; none for the query's filter. */
	measure?: string;
	/** The condition narrows the whole filter (`narrowed`), wherever it was asked for. */
	around?: boolean;
	/**
	 * A condition already in the filter, edited: the editor opens on its test, and saving changes
	 * that test where the condition stands, as Explore edits a condition of its sentence.
	 */
	editing?: Editing;
	/** Drawn in place of the search its field was picked from: focus goes to its first control. */
	takesFocus?: boolean;
	onDone: () => void;
}) {
	const { b, member, editing } = props;
	const { messages } = useDashboards();
	const ops = OPS[typeOf(b, member)] ?? OPS.string ?? [];
	const [start] = useState(() => startOf(ops, editing));
	const [op, setOp] = useState<Op>(start.op);
	const [picked, setPicked] = useState<readonly Primitive[]>(start.picked);
	const [typed, setTyped] = useState<readonly string[]>(start.typed);
	const values = valuesFor(op, picked, typed);
	return (
		<Inline onClose={props.onDone} takesFocus={props.takesFocus === true}>
			<b>{b.labelOf(member)}</b>
			<OpChips ops={ops} on={op} pick={setOp} />
			<Inputs
				member={member}
				op={op}
				picked={picked}
				onToggle={(v) => {
					setPicked((c) => (c.includes(v) ? c.filter((x) => x !== v) : [...c, v]));
				}}
				typed={typed}
				onType={(i, text) => {
					setTyped((t) => Object.assign([...t], { [i]: text }));
				}}
			/>
			<Actions
				ready={values !== undefined}
				{...(editing === undefined ? {} : { label: messages.exploreUpdateFilter })}
				onCancel={props.onDone}
				onAdd={() => {
					if (values === undefined) return;
					const scope = props.measure === undefined ? {} : { measure: props.measure };
					if (editing === undefined) b.addFilter({ member, op, values, ...whereOf(props) });
					else b.replaceFilter({ id: editing.id, member, op, values, ...scope });
					props.onDone();
				}}
			/>
		</Inline>
	);
}
