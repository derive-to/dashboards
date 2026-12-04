import {
	type Control,
	isValuePick,
	type MetaMember,
	type MetaResponse,
	type Picks,
	type Primitive,
	parseMemberId,
} from "@derive-to/dashboards-core";
import { useContext, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { metaKey, useDashboards } from "../context";
import { signedOut } from "../failure-words";
import { ScopeContext } from "../scope";

export type FilterBarProps = {
	controls: readonly Control[];
	picks: Picks;
	onChange: (picks: Picks) => void;
	/** The dashboard's own time zone when it sets one; calendar days are read in it. */
	timezone?: string | undefined;
	/**
	 * The dates most of the tiles cover, as text: a range ("Aug 23 to Nov 20"), or
	 * `messages.tileAllTime` ("All time") when most of them read every date, so it is words to
	 * show, never dates to parse. The date control says them: in place of "Each widget's own"
	 * when nothing is picked, and beside a pick that names no dates itself ("Last 30 days"). Left
	 * out when the tiles share none; null while their answers are on their way, when the control
	 * says neither.
	 */
	span?: string | null | undefined;
	/**
	 * Those dates in words, when they are counted back from now ("Last 13 weeks"). The date
	 * control says it before the dates while nothing is picked. Left out for dates that are
	 * fixed, or that the tiles do not share.
	 */
	period?: string | undefined;
};

const LOOKUP_LIMIT = 24;
const noop = (): void => {};

/** A control's values as a bar lists them: what is known, whether a read is under way or failed. */
export type ValuesState = {
	values: readonly Primitive[];
	loading: boolean;
	/** The last read failed (earlier values may still be shown); `retry` asks again. */
	failed: boolean;
	/** It failed because the viewer is signed out: asking again cannot pass until they sign in. */
	signedOut: boolean;
	retry: () => void;
	/** For a labelled field: each listed value's label. */
	labels?: Readonly<Record<string, string>>;
};
const NONE: readonly Primitive[] = [];

/** A control's own list, searched; the same array while nothing changed, for effects. */
function useOwnValues(own: readonly Primitive[] | "lookup" | undefined, search: string) {
	return useMemo(() => {
		if (typeof own !== "object") return null;
		const needle = search.toLowerCase();
		return needle === "" ? own : own.filter((v) => String(v).toLowerCase().includes(needle));
	}, [own, search]);
}

/** A lookup control's values from the server, searched there; none for a control's own list. */
function useLookup(control: Extract<Control, { kind: "filter" }>, search: string, limit: number) {
	const { client, contextKey } = useDashboards();
	const scope = useContext(ScopeContext);
	// While editing, the values are the draft's: a control added there, or on a dashboard never
	// published, has none in a published version.
	const draft = scope?.draft === true;
	const key =
		typeof control.values === "object" || scope === null
			? null
			: [
					"dd-values",
					scope.dashboardId,
					control.id,
					control.member,
					draft,
					search,
					limit,
					contextKey,
				];
	return useSWR(
		key,
		() =>
			client.controlValues({
				dashboardId: scope?.dashboardId ?? "",
				controlId: control.id,
				limit,
				...(search === "" ? {} : { search }),
				...(draft ? { draft: true as const } : {}),
			}),
		{ keepPreviousData: true, dedupingInterval: 180_000 },
	);
}

/**
 * A filter control's values: its own list, or for "lookup" the values its member has that this
 * viewer can see, narrowed by `search` on the server. For any filter bar, the built-in one or yours.
 */
export function useControlValues(
	control: Extract<Control, { kind: "filter" }>,
	options: { search?: string; limit?: number } = {},
): ValuesState {
	const search = options.search ?? "";
	const fetched = useLookup(control, search, options.limit ?? LOOKUP_LIMIT);
	const ownValues = useOwnValues(control.values, search);
	if (ownValues !== null)
		return { values: ownValues, loading: false, failed: false, signedOut: false, retry: noop };
	return {
		values: fetched.data?.values ?? NONE,
		...(fetched.data?.labels === undefined ? {} : { labels: fetched.data.labels }),
		loading: fetched.isLoading,
		failed: fetched.error !== undefined,
		signedOut: signedOut(fetched.error),
		retry: () => {
			void fetched.mutate();
		},
	};
}

/** A member in the viewer's meta: its own source's dimension, or one a join reaches. */
export function fieldOf(meta: MetaResponse | undefined, member: string): MetaMember | undefined {
	const ref = parseMemberId(member);
	const source = meta?.sources.find((s) => s.name === ref?.source);
	if (ref === undefined || source === undefined) return undefined;
	if (ref.join === undefined) return source.dimensions.find((d) => d.id === member);
	const join = source.joins.find((j) => j.name === ref.join);
	const target = meta?.sources.find((s) => s.name === join?.source);
	return target?.dimensions.find((d) => d.id === `${target.name}.${ref.name}`);
}

/**
 * What the model says about each filter control's field: its type (a text list, a number, a yes
 * or no), value tones, number buckets and unit. A filter bar draws the right picker from it, with
 * nothing configured by the host. Undefined while loading, or for a viewer the meta is not open to.
 */
export function useFilterFields(
	controls: readonly Control[],
): Readonly<Record<string, MetaMember | undefined>> {
	const { client, contextKey } = useDashboards();
	const { data } = useSWR(metaKey(contextKey), () => client.meta());
	return Object.fromEntries(
		controls.map((c) => [c.id, c.kind === "filter" ? fieldOf(data, c.member) : undefined]),
	);
}

/**
 * The labels of the values chosen in labelled lookup controls, read once per change of the
 * picks, so a chip says a name, never an id, even for a value no list has shown yet.
 */
export function useChosenLabels(
	controls: readonly Control[],
	picks: Picks,
	fields: Readonly<Record<string, MetaMember | undefined>>,
): Readonly<Record<string, Readonly<Record<string, string>>>> {
	const { client, contextKey } = useDashboards();
	const scope = useContext(ScopeContext);
	const wanted = controls.flatMap((c) => {
		const pick = picks[c.id];
		if (c.kind !== "filter" || fields[c.id]?.labelled !== true || !isValuePick(pick)) return [];
		const keys = pick.values.filter((v): v is string => typeof v === "string");
		return keys.length === 0 ? [] : [{ controlId: c.id, keys }];
	});
	const draft = scope?.draft === true;
	const key =
		scope === null || wanted.length === 0
			? null
			: ["dd-chosen-labels", scope.dashboardId, draft, JSON.stringify(wanted), contextKey];
	const { data } = useSWR(key, () =>
		Promise.all(
			wanted.map(async (w) => {
				const page = await client.controlValues({
					dashboardId: scope?.dashboardId ?? "",
					controlId: w.controlId,
					keys: w.keys,
					limit: w.keys.length,
					...(draft ? { draft: true as const } : {}),
				});
				return [w.controlId, page.labels ?? {}] as const;
			}),
		).then((pairs) => Object.fromEntries(pairs)),
	);
	return data ?? NO_LABELS;
}
const NO_LABELS = {};

/** A value that settles: it follows `value` once it has not changed for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
	const [out, setOut] = useState(value);
	useEffect(() => {
		const t = setTimeout(() => {
			setOut(value);
		}, ms);
		return () => {
			clearTimeout(t);
		};
	}, [value, ms]);
	return out;
}
