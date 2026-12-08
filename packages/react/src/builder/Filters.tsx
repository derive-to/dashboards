import { createContext, useContext, useState } from "react";
import { useDashboards } from "../context";
import { FilterEditor } from "./FilterEditor";
import { type Child, type Condition, type GroupMode, type Tree, treeOf } from "./filter-tree";
import { fieldIn } from "./labels";
import { fieldOptions } from "./options";
import { Picker, unhinted } from "./Picker";
import { Entry, Section, type SectionProps } from "./Sections";
import { type FilterScope, filterIn } from "./state";
import type { Builder } from "./useBuilder";
import { useValueWords } from "./Values";

/** Where a new condition goes: the top, a group, or a new group of its own. */
export type Target = { group?: string } | undefined;

/** The query's own filter. */
const TOP: FilterScope = {};

/** The filter the parts below edit: the query's own, or one measure's. */
const Scope = createContext<FilterScope>(TOP);

/**
 * Whether a part the builder cannot edit is locked: it cannot be removed, and how the parts
 * beside it match cannot be changed around it. A host sets it where such a part is a rule of
 * its own that a measure is defined by.
 */
export const KeptLocked = createContext(false);

/**
 * Whether a new condition narrows the whole filter: beside a locked part, where the parts match
 * by any, one more would let rows past the locked part.
 */
const Narrows = createContext(false);

/** Whether the builder edits the query's own filter: not where a host draws its own editor. */
export const OwnFilter = createContext(true);

/** A condition's test in the viewer's words, a value that is an id by its name. */
export function useTest(b: Builder) {
	const { messages } = useDashboards();
	const said = useValueWords(b);
	return (c: Condition) =>
		messages.filterTest(
			c.op,
			c.values.map((v) => said(c.member, v)),
		);
}

/** Chips that say how a part matches: all, any (and, for a group, none) of its conditions. */
function ModeChips(props: {
	modes: readonly GroupMode[];
	on: GroupMode;
	pick: (m: GroupMode) => void;
}) {
	const { messages } = useDashboards();
	return (
		<span className="dd-seg">
			{props.modes.map((m) => (
				<button
					key={m}
					type="button"
					aria-pressed={props.on === m}
					onClick={() => {
						props.pick(m);
					}}
				>
					{messages.modes[m]}
				</button>
			))}
		</span>
	);
}

function ConditionEntry({ b, c }: { b: Builder; c: Condition }) {
	const test = useTest(b);
	const scope = useContext(Scope);
	return (
		<Entry
			label={b.labelOf(c.member)}
			detail={test(c)}
			onRemove={() => {
				b.removeFilter(c.id, scope);
			}}
		/>
	);
}

/** A group's head: how it matches its conditions, and removing it whole. */
function GroupHead(props: { mode: GroupMode; pick: (m: GroupMode) => void; remove: () => void }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-range-row">
			<ModeChips modes={["all", "any", "none"]} on={props.mode} pick={props.pick} />
			<span className="dd-grow" />
			<button
				type="button"
				className="dd-entry-remove"
				aria-label={messages.removeGroup}
				title={messages.removeGroup}
				onClick={props.remove}
			>
				×
			</button>
		</div>
	);
}

/** A group: how it matches, its conditions, and adding one more to it. */
function Group(props: { b: Builder; child: Extract<Child, { kind: "group" }>; onAdd: () => void }) {
	const { messages } = useDashboards();
	const scope = useContext(Scope);
	const { b, child } = props;
	// A group that holds a locked part keeps how it matches, and cannot go whole.
	const fixed = useContext(KeptLocked) && !listed(b, child.conditions);
	return (
		<div className="dd-filter-group" data-mode={child.mode}>
			{fixed ? null : (
				<GroupHead
					mode={child.mode}
					pick={(mode) => {
						b.setFilterMode({ mode, group: child.id, ...scope });
					}}
					remove={() => {
						b.removeFilter(child.id, scope);
					}}
				/>
			)}
			{child.conditions.map((c) => (
				<Part key={c.id} b={b} c={c} />
			))}
			{/* Beside a locked part, one more under "any" or "none" would let rows past it. */}
			{fixed && child.mode !== "all" ? null : (
				<button type="button" className="dd-link" onClick={props.onAdd}>
					{messages.addToGroup}
				</button>
			)}
		</div>
	);
}

/**
 * Whether the viewer's listing holds every field these conditions test. A condition on a field
 * the listing does not hold (one a host keeps out of it) has no name to show and no values to
 * pick, so it is kept as written, never shown as a raw id and value: so is every one until
 * the listing has loaded.
 */
function listed(b: Builder, conditions: readonly Condition[]): boolean {
	return conditions.every((c) => knows(b, c.member));
}

/** Whether the viewer's listing holds a member's field (its own, or one a join away). */
function knows(b: Builder, member: string): boolean {
	return fieldIn(b.meta, member) !== undefined;
}

/**
 * One condition: its field and test, or kept as written where the listing does not hold its
 * field. Alone or in a group, each is judged by itself, so a condition a person added stays
 * editable beside one that is kept.
 */
function Part({ b, c }: { b: Builder; c: Condition }) {
	return listed(b, [c]) ? <ConditionEntry b={b} c={c} /> : <KeptEntry b={b} id={c.id} />;
}

/** A part the builder does not edit, kept as written: it can only be removed whole. */
function KeptEntry({ b, id }: { b: Builder; id: string }) {
	const { messages } = useDashboards();
	const scope = useContext(Scope);
	const locked = useContext(KeptLocked);
	return (
		<Entry
			grip={<Lock />}
			label={messages.keptNested}
			title={messages.keptAsWritten}
			onRemove={
				locked
					? undefined
					: () => {
							b.removeFilter(id, scope);
						}
			}
		/>
	);
}

/** Whether a part is one the builder cannot edit: not a condition, or one on a field not listed. */
const isKept = (b: Builder, child: Child): boolean =>
	child.kind === "kept" ||
	(child.kind === "condition" && !listed(b, [child.node])) ||
	(child.kind === "group" && !listed(b, child.conditions));

/** A lock: this part is not edited here. */
function Lock() {
	return (
		<svg className="dd-entry-lock" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
			<rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
			<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
		</svg>
	);
}

function ChildView(props: { b: Builder; child: Child; onAddTo: (group: string) => void }) {
	const { messages } = useDashboards();
	const scope = useContext(Scope);
	const locked = useContext(KeptLocked);
	const { b, child } = props;
	if (child.kind === "condition") return <Part b={b} c={child.node} />;
	if (child.kind === "group")
		return (
			<Group
				b={b}
				child={child}
				onAdd={() => {
					props.onAddTo(child.id);
				}}
			/>
		);
	const node = child.node;
	// A kept leaf names its field where the listing holds it, never by a raw id.
	const own = "member" in node && knows(b, node.member);
	return (
		<Entry
			grip={<Lock />}
			label={own ? b.labelOf(node.member) : messages.keptNested}
			title={messages.keptAsWritten}
			onRemove={
				locked
					? undefined
					: () => {
							b.removeFilter(node.id, scope);
						}
			}
		/>
	);
}

/** The fields a filter tests, in one line. */
function summaryOf(
	b: Builder,
	children: readonly Child[],
	test: (c: Condition) => string,
	words: { none: string; nested: string },
): string {
	if (children.length === 0) return words.none;
	return children
		.map((c) => {
			// A condition on a field the listing does not hold is never said by its raw id.
			const said = (k: Condition) => (listed(b, [k]) ? b.labelOf(k.member) : words.nested);
			if (c.kind === "condition")
				return listed(b, [c.node]) ? `${said(c.node)} ${test(c.node)}` : words.nested;
			if (c.kind === "group") return `(${c.conditions.map(said).join(", ")})`;
			return "member" in c.node && knows(b, c.node.member)
				? b.labelOf(c.node.member)
				: words.nested;
		})
		.join(", ");
}

/** Picking a field, then its condition, for wherever `target` says. */
function Adding(props: { b: Builder; target: NonNullable<Target>; onDone: () => void }) {
	const { messages } = useDashboards();
	const scope = useContext(Scope);
	const narrows = useContext(Narrows);
	const [member, setMember] = useState<string>();
	const source = props.b.state.query?.source ?? "";
	if (member === undefined)
		return (
			<Picker
				options={unhinted(fieldOptions(props.b.meta, source))}
				placeholder={messages.searchOnlyFields}
				autoFocus
				onPick={setMember}
				onClose={props.onDone}
			/>
		);
	return (
		<FilterEditor
			b={props.b}
			member={member}
			{...(narrows ? {} : props.target)}
			{...scope}
			around={narrows}
			onDone={props.onDone}
		/>
	);
}

/** The filter in one line, for its folded section. */
function useSummary(b: Builder): string {
	const { messages } = useDashboards();
	const test = useTest(b);
	return summaryOf(b, treeOf(b.state.query?.filters).children, test, {
		none: messages.noFilters,
		nested: messages.keptNested,
	});
}

/** How the top matches its parts: all of them, or any. */
function TopMode({ b, mode }: { b: Builder; mode: Tree["mode"] }) {
	const { messages } = useDashboards();
	const scope = useContext(Scope);
	return (
		<div className="dd-range-row">
			{messages.matching}
			<ModeChips
				modes={["all", "any"]}
				on={mode}
				pick={(m) => {
					b.setFilterMode({ mode: m, ...scope });
				}}
			/>
		</div>
	);
}

/**
 * One filter's conditions and groups, and adding to them: the query's own, or (with `measure`)
 * the one a single measure counts by. `target` is where a new condition is being added.
 */
export function FilterList(props: {
	b: Builder;
	scope: FilterScope;
	target: Target;
	setTarget: (target: Target) => void;
	/** What an empty filter says; nothing when left out. */
	empty?: string;
}) {
	const { b, scope, target, setTarget } = props;
	const locked = useContext(KeptLocked);
	const query = b.state.query;
	if (query === undefined) return null;
	const tree = treeOf(filterIn(query, scope));
	const none = tree.children.length === 0;
	// Beside a locked part, the parts match as they do: changing that would change the part.
	const fixed = locked && tree.children.some((child) => isKept(b, child));
	return (
		<Scope.Provider value={scope}>
			<Narrows.Provider value={fixed && tree.mode === "any"}>
				{none && target === undefined && props.empty !== undefined && props.empty !== "" ? (
					<p className="dd-muted">{props.empty}</p>
				) : null}
				{tree.children.length > 1 && !fixed ? <TopMode b={b} mode={tree.mode} /> : null}
				{tree.children.map((child) => (
					<ChildView
						key={child.kind === "group" ? child.id : child.node.id}
						b={b}
						child={child}
						onAddTo={(group) => {
							setTarget({ group });
						}}
					/>
				))}
				<AddMore none={none} target={target} setTarget={setTarget} b={b} />
			</Narrows.Provider>
		</Scope.Provider>
	);
}

/** Under a filter's parts: the editor of the condition being added, else the link for a new group. */
function AddMore(props: {
	b: Builder;
	none: boolean;
	target: Target;
	setTarget: (target: Target) => void;
}) {
	const { messages } = useDashboards();
	const { target, setTarget } = props;
	if (target !== undefined)
		return (
			<Adding
				key={target.group ?? "top"}
				b={props.b}
				target={target}
				onDone={() => {
					setTarget(undefined);
				}}
			/>
		);
	if (props.none) return null;
	return (
		<button
			type="button"
			className="dd-link"
			onClick={() => {
				setTarget({ group: "new" });
			}}
		>
			{messages.addGroup}
		</button>
	);
}

/** Filters: the widget's own, on top of whatever the dashboard applies. */
export function FilterSection({ b }: SectionProps) {
	const summary = useSummary(b);
	const { messages } = useDashboards();
	const [target, setTarget] = useState<Target>();
	if (b.state.query === undefined) return null;
	return (
		<Section
			title={messages.filters}
			summary={summary}
			onAdd={() => {
				setTarget({});
			}}
		>
			<FilterList
				b={b}
				scope={TOP}
				target={target}
				setTarget={setTarget}
				empty={messages.noFilters}
			/>
		</Section>
	);
}
