import { type ReactNode, useState } from "react";
import { FilterEditor } from "../builder/FilterEditor";
import { FilterList, type Target } from "../builder/Filters";
import { type Condition, treeOf } from "../builder/filter-tree";
import { fieldOptions } from "../builder/options";
import { Picker, unhinted } from "../builder/Picker";
import type { Builder } from "../builder/useBuilder";
import { useDashboards } from "../context";
import { Pick } from "./Pick";
import { spaced } from "./Question";
import type { Part, SentencePick } from "./sentence";

// The second line of the sentence: "Only [Status is Done] [+ Filter]". A condition opens its own
// editor, on its test, with Remove and the whole filter a link away; a group, or a top that
// matches any of its parts, opens the whole filter, as the builder edits it.

/** The whole filter as the builder edits it: how its parts match, its groups, adding one more. */
function AllFilters({ b }: { b: Builder }) {
	const { messages } = useDashboards();
	const [target, setTarget] = useState<Target>();
	return (
		<div className="dd-explore-filter-all">
			<FilterList b={b} scope={{}} target={target} setTarget={setTarget} />
			{target === undefined ? (
				<button
					type="button"
					className="dd-link"
					onClick={() => {
						setTarget({});
					}}
				>
					{messages.addFilter}
				</button>
			) : null}
		</div>
	);
}

/**
 * One condition: its editor on its test, then Remove and the whole filter. Only a condition the
 * builder can edit opens here, so Remove is always offered: a host's lock (`keptLocked`) is on
 * the parts kept as written, which open the whole filter instead.
 */
function ConditionEditor(props: { b: Builder; c: Condition; close: () => void }) {
	const { messages } = useDashboards();
	const [all, setAll] = useState(false);
	const { b, c } = props;
	if (all) return <AllFilters b={b} />;
	return (
		<div className="dd-explore-filter">
			<FilterEditor
				b={b}
				member={c.member}
				editing={{ id: c.id, op: c.op, values: c.values }}
				onDone={props.close}
			/>
			<div className="dd-explore-filter-foot">
				<button
					type="button"
					className="dd-button dd-quiet"
					onClick={() => {
						b.removeFilter(c.id);
						props.close();
					}}
				>
					{messages.exploreRemove}
				</button>
				<button
					type="button"
					className="dd-link"
					onClick={() => {
						setAll(true);
					}}
				>
					{messages.exploreAllFilters}
				</button>
			</div>
		</div>
	);
}

/** A field to filter by, then its test. */
function AddCondition({ b, close }: { b: Builder; close: () => void }) {
	const { messages } = useDashboards();
	const [member, setMember] = useState<string>();
	const source = b.state.query?.source ?? "";
	if (member === undefined)
		return (
			<Picker
				options={unhinted(fieldOptions(b.meta, source))}
				placeholder={messages.searchOnlyFields}
				autoFocus
				onPick={setMember}
				onClose={close}
			/>
		);
	return <FilterEditor b={b} member={member} takesFocus onDone={close} />;
}

/** The condition a pick stands for, where it stands for one the builder can edit. */
function conditionOf(b: Builder, id: string | undefined): Condition | undefined {
	const child = treeOf(b.state.query?.filters).children.find(
		(c) => c.kind === "condition" && c.node.id === id,
	);
	if (child?.kind !== "condition") return undefined;
	const listed = fieldOptions(b.meta, b.state.query?.source ?? "").some(
		(o) => o.id === child.node.member,
	);
	return listed ? child.node : undefined;
}

/** One pick of the filter line: a condition, a group, the whole filter, or + Filter. */
function FilterPick({ b, part }: { b: Builder; part: SentencePick }) {
	const { messages } = useDashboards();
	if (part.role === "add-filter")
		return (
			<Pick
				role={messages.exploreAddFilterName}
				text={part.text}
				name={messages.exploreAddFilterName}
				className="dd-explore-add-filter"
				chevron={false}
				opens="dialog"
				label={messages.exploreAddFilterName}
			>
				{(close) => <AddCondition b={b} close={close} />}
			</Pick>
		);
	const c = conditionOf(b, part.of);
	return (
		<Pick
			role={messages.explorePickRoles.filter}
			text={part.text}
			opens="dialog"
			label={messages.explorePickRoles.filter}
		>
			{(close) =>
				c === undefined ? <AllFilters b={b} /> : <ConditionEditor b={b} c={c} close={close} />
			}
		</Pick>
	);
}

/** "Only" and the filter's picks, then + Filter; a host's own filter editor in its place. */
export function FilterLine(props: { b: Builder; parts: readonly Part[]; host?: ReactNode }) {
	if (props.host !== undefined) return <div className="dd-explore-filters">{props.host}</div>;
	if (props.parts.length === 0) return null;
	return (
		<div className="dd-explore-filters dd-explore-line">
			{spaced(
				props.parts.map((part, i) =>
					part.kind === "word" ? (
						<span key={`w${String(i)}`} className="dd-explore-word">
							{part.text}
						</span>
					) : (
						<FilterPick key={`${part.role}${part.of ?? String(i)}`} b={props.b} part={part} />
					),
				),
			)}
		</div>
	);
}
