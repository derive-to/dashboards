import { useState } from "react";
import { useDashboards } from "../context";
import { FilterEditor } from "./FilterEditor";
import { type Child, type Condition, type GroupMode, type Tree, treeOf } from "./filter-tree";
import { fieldOptions } from "./options";
import { Picker } from "./Picker";
import { Entry, Section, type SectionProps } from "./Sections";
import type { Builder } from "./useBuilder";
import { useValueWords } from "./Values";

/** Where a new condition goes: the top, a group, or a new group of its own. */
type Target = { group?: string } | undefined;

/** A condition's test in the viewer's words, a value that is an id by its name. */
function useTest(b: Builder) {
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
	return (
		<Entry
			label={b.labelOf(c.member)}
			detail={test(c)}
			onRemove={() => {
				b.removeFilter(c.id);
			}}
		/>
	);
}

/** A group: how it matches, its conditions, and adding one more to it. */
function Group(props: { b: Builder; child: Extract<Child, { kind: "group" }>; onAdd: () => void }) {
	const { messages } = useDashboards();
	const { b, child } = props;
	return (
		<div className="dd-filter-group" data-mode={child.mode}>
			<div className="dd-range-row">
				<ModeChips
					modes={["all", "any", "none"]}
					on={child.mode}
					pick={(mode) => {
						b.setFilterMode({ mode, group: child.id });
					}}
				/>
				<span className="dd-grow">{messages.ofThese}</span>
				<button
					type="button"
					className="dd-entry-remove"
					aria-label={messages.removeGroup}
					title={messages.removeGroup}
					onClick={() => {
						b.removeFilter(child.id);
					}}
				>
					×
				</button>
			</div>
			{child.conditions.map((c) => (
				<ConditionEntry key={c.id} b={b} c={c} />
			))}
			<button type="button" className="dd-link" onClick={props.onAdd}>
				{messages.addToGroup}
			</button>
		</div>
	);
}

function ChildView(props: { b: Builder; child: Child; onAddTo: (group: string) => void }) {
	const { messages } = useDashboards();
	const { b, child } = props;
	if (child.kind === "condition") return <ConditionEntry b={b} c={child.node} />;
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
	const own = "member" in node;
	return (
		<Entry
			label={own ? b.labelOf(node.member) : messages.keptNested}
			{...(own ? { detail: messages.keptAsWritten } : {})}
			onRemove={() => {
				b.removeFilter(node.id);
			}}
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
			if (c.kind === "condition") return `${b.labelOf(c.node.member)} ${test(c.node)}`;
			if (c.kind === "group") return `(${c.conditions.map((k) => b.labelOf(k.member)).join(", ")})`;
			return "member" in c.node ? b.labelOf(c.node.member) : words.nested;
		})
		.join(", ");
}

/** Picking a field, then its condition, for wherever `target` says. */
function Adding(props: { b: Builder; target: NonNullable<Target>; onDone: () => void }) {
	const { messages } = useDashboards();
	const [member, setMember] = useState<string>();
	const source = props.b.state.query?.source ?? "";
	if (member === undefined)
		return (
			<Picker
				options={fieldOptions(props.b.meta, source)}
				placeholder={messages.searchFields}
				autoFocus
				onPick={setMember}
				onClose={props.onDone}
			/>
		);
	return <FilterEditor b={props.b} member={member} {...props.target} onDone={props.onDone} />;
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

/** How the top matches its parts: "Rows matching all of these". */
function TopMode({ b, mode }: { b: Builder; mode: Tree["mode"] }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-range-row">
			{messages.matching}
			<ModeChips
				modes={["all", "any"]}
				on={mode}
				pick={(m) => {
					b.setFilterMode({ mode: m });
				}}
			/>
			{messages.ofThese}
		</div>
	);
}

/** Filters: the widget's own, on top of whatever the dashboard applies. */
export function FilterSection({ b }: SectionProps) {
	const summary = useSummary(b);
	const { messages } = useDashboards();
	const [target, setTarget] = useState<Target>();
	const query = b.state.query;
	if (query === undefined) return null;
	const tree = treeOf(query.filters);
	const done = () => {
		setTarget(undefined);
	};
	return (
		<Section
			title={messages.filters}
			summary={summary}
			onAdd={() => {
				setTarget({});
			}}
		>
			{tree.children.length === 0 && target === undefined ? (
				<p className="dd-muted">{messages.noFilters}</p>
			) : null}
			{tree.children.length > 1 ? <TopMode b={b} mode={tree.mode} /> : null}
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
			{target === undefined && tree.children.length === 0 ? null : target === undefined ? (
				<button
					type="button"
					className="dd-link"
					onClick={() => {
						setTarget({ group: "new" });
					}}
				>
					{messages.addGroup}
				</button>
			) : (
				<Adding key={target.group ?? "top"} b={b} target={target} onDone={done} />
			)}
		</Section>
	);
}
