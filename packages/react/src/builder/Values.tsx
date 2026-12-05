import type { Primitive } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import type { DashboardsClient } from "../client";
import { useDashboards } from "../context";
import { useDebounced } from "../debounce";
import { Input } from "../primitives";
import { type Condition, type Tree, treeOf } from "./filter-tree";
import type { Builder } from "./useBuilder";

/** One value's row: a check, on when it is chosen, and the value by its name. */
function ValueRow(props: { on: boolean; label: string; onClick: () => void }) {
	return (
		<button
			type="button"
			className="dd-value-option"
			aria-pressed={props.on}
			title={props.label}
			onClick={props.onClick}
		>
			<span className="dd-fb-check" data-on={props.on || undefined} aria-hidden />
			<span className="dd-value-text">{props.label}</span>
		</button>
	);
}

/**
 * A field's values as one list that scrolls, a check beside each chosen one; a value that is an
 * id shows by its name. What is chosen leads the list, so a search never hides it.
 */
function ValueList(props: {
	values: readonly Primitive[];
	labels: Readonly<Record<string, string>>;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
}) {
	const { messages } = useDashboards();
	const rows = [...props.chosen, ...props.values.filter((v) => !props.chosen.includes(v))];
	if (rows.length === 0) return null;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own box and legend; the list has one already
		<div className="dd-picker-list dd-value-list" role="group" aria-label={messages.searchValues}>
			{rows.map((v) => (
				<ValueRow
					key={String(v)}
					on={props.chosen.includes(v)}
					label={v === null ? messages.empty : (props.labels[String(v)] ?? String(v))}
					onClick={() => {
						props.onToggle(v);
					}}
				/>
			))}
		</div>
	);
}

/** What the value list is doing when it has nothing to show: loading, failed (with Retry), or empty. */
function ValuesState(props: {
	loading: boolean;
	failed: boolean;
	empty: boolean;
	/** The source's list was cut before it was searched: more values exist than were read. */
	cut: boolean;
	retry: () => void;
}) {
	const { messages } = useDashboards();
	if (props.failed)
		return (
			<p className="dd-builder-error" role="alert">
				{messages.readFailed}{" "}
				<button type="button" className="dd-button dd-quiet" onClick={props.retry}>
					{messages.drillRetry}
				</button>
			</p>
		);
	if (props.loading) return <p className="dd-builder-note">{messages.loading}</p>;
	// An empty page of a cut list is no proof the value does not exist: it says to search on.
	if (props.cut)
		return props.empty ? <p className="dd-builder-note">{messages.valuesCut}</p> : null;
	return props.empty ? <p className="dd-builder-note">{messages.noValues}</p> : null;
}

/** The most keys one names lookup takes (`/meta/values`): more are asked in turns of this many. */
const KEYS_AT_ONCE = 200;

/** The names of a field's values by key, asked in turns the endpoint takes. */
async function namesOf(
	client: DashboardsClient,
	member: string,
	keys: readonly string[],
): Promise<Record<string, string>> {
	const turns = Array.from({ length: Math.ceil(keys.length / KEYS_AT_ONCE) }, (_, i) =>
		keys.slice(i * KEYS_AT_ONCE, (i + 1) * KEYS_AT_ONCE),
	);
	const pages = await Promise.all(
		turns.map((turn) => client.memberValues({ member, keys: turn, limit: turn.length })),
	);
	const names: Record<string, string> = {};
	for (const page of pages) Object.assign(names, page.labels);
	return names;
}

/** A field's values to pick from: the ones this viewer can see, narrowed as they type. */
export function ValuePicker(props: {
	member: string;
	chosen: readonly Primitive[];
	onToggle: (value: Primitive) => void;
}) {
	const { client, contextKey, messages } = useDashboards();
	const [search, setSearch] = useState("");
	const sent = useDebounced(search, 250);
	const values = useSWR(["dd-member-values", props.member, sent, contextKey], () =>
		client.memberValues({
			member: props.member,
			limit: 50,
			...(sent === "" ? {} : { search: sent }),
		}),
	);
	// What is chosen reads by its name whatever the search lists: its names are read by key.
	const keys = props.chosen.flatMap((v) => (v === null ? [] : [String(v)])).toSorted();
	const named = useSWR(
		keys.length === 0 ? null : ["dd-chosen-labels", props.member, keys, contextKey],
		async () => ({ labels: await namesOf(client, props.member, keys) }),
		{ keepPreviousData: true },
	);
	return (
		<>
			<Input
				className="dd-search"
				type="search"
				placeholder={messages.searchValues}
				value={search}
				onChange={(event) => {
					setSearch(event.target.value);
				}}
			/>
			<ValueList
				values={values.data?.values ?? []}
				labels={{ ...named.data?.labels, ...values.data?.labels }}
				chosen={props.chosen}
				onToggle={props.onToggle}
			/>
			<ValuesState
				loading={values.isLoading}
				failed={values.error !== undefined}
				empty={values.data?.values.length === 0}
				cut={values.data?.more === true}
				retry={() => void values.mutate()}
			/>
		</>
	);
}

/** The conditions of a filter the builder edits, a group's among them. */
const conditionsIn = (tree: Tree): Condition[] =>
	tree.children.flatMap((child) =>
		child.kind === "condition" ? [child.node] : child.kind === "group" ? child.conditions : [],
	);

/**
 * How a filter's values read: a value of a field whose values are ids (`labelled` in the meta)
 * by its name, any other as itself. The names of what the filter holds are read once per field
 * (`/meta/values` with `keys`), and again only when the filter's values change.
 */
export function useValueWords(b: Builder): (member: string, value: Primitive) => string {
	const { client, contextKey, messages } = useDashboards();
	const labelled = new Set(
		b.meta.sources.flatMap((s) => s.dimensions.filter((d) => d.labelled === true).map((d) => d.id)),
	);
	const held = new Map<string, Set<string>>();
	// The query's own filter, and each measure's: a condition reads by name wherever it is.
	const filters = [b.state.query?.filters, ...(b.state.query?.measures ?? []).map((m) => m.filter)];
	for (const c of filters.flatMap((filter) => conditionsIn(treeOf(filter)))) {
		if (!labelled.has(c.member)) continue;
		const keys = held.get(c.member) ?? new Set<string>();
		for (const v of c.values) if (v !== null) keys.add(String(v));
		held.set(c.member, keys);
	}
	const asked = [...held].map(([member, keys]) => [member, [...keys].toSorted()] as const);
	const names = useSWR(
		asked.length === 0 ? null : ["dd-filter-labels", asked, contextKey],
		async () => {
			const read = await Promise.all(
				asked.map(async ([member, keys]) => {
					return [member, await namesOf(client, member, keys)] as const;
				}),
			);
			return new Map(read);
		},
	);
	return (member, value) =>
		value === null ? messages.empty : (names.data?.get(member)?.[String(value)] ?? String(value));
}
