import type {
	Control,
	MetaMember,
	MetaResponse,
	Picks,
	Primitive,
} from "@derive-to/dashboards-core";
import { useContext, useMemo } from "react";
import useSWR from "swr";
import { useDashboards } from "../context";
import { ScopeContext } from "../scope";

export type FilterBarProps = {
	controls: readonly Control[];
	picks: Picks;
	onChange: (picks: Picks) => void;
	/** The dashboard's own time zone when it sets one; calendar days are read in it. */
	timezone?: string | undefined;
};

const LOOKUP_LIMIT = 24;
const NONE: readonly Primitive[] = [];

/**
 * A filter control's values: its own list, or for "lookup" the values its member has that this
 * viewer can see, narrowed by `search` on the server. For any filter bar, the built-in one or yours.
 */
export function useControlValues(
	control: Extract<Control, { kind: "filter" }>,
	options: { search?: string; limit?: number } = {},
): { values: readonly Primitive[]; loading: boolean } {
	const { client } = useDashboards();
	const scope = useContext(ScopeContext);
	const own = control.values;
	const search = options.search ?? "";
	const limit = options.limit ?? LOOKUP_LIMIT;
	// While editing, the values are the draft's: a control added there, or on a dashboard never
	// published, has none in a published version.
	const draft = scope?.draft === true;
	const lookup =
		typeof own === "object" || scope === null
			? null
			: ["dd-values", scope.dashboardId, control.id, draft, search, limit];
	const fetched = useSWR(
		lookup,
		() =>
			client.controlValues({
				dashboardId: scope?.dashboardId ?? "",
				controlId: control.id,
				limit,
				...(search === "" ? {} : { search }),
				...(draft ? { draft: true as const } : {}),
			}),
		{ keepPreviousData: true },
	);
	// The same array while nothing changed, so a caller can depend on it in an effect.
	const ownValues = useMemo(() => {
		const needle = search.toLowerCase();
		if (typeof own === "object" && needle !== "")
			return own.filter((v) => String(v).toLowerCase().includes(needle));
		return typeof own === "object" ? own : null;
	}, [own, search]);
	if (ownValues !== null) return { values: ownValues, loading: false };
	return { values: fetched.data?.values ?? NONE, loading: fetched.isLoading };
}

/** A member in the viewer's meta: its own source's dimension, or one a join reaches. */
export function fieldOf(meta: MetaResponse | undefined, member: string): MetaMember | undefined {
	const [sourceName, a, b] = member.split(".");
	const source = meta?.sources.find((s) => s.name === sourceName);
	if (source === undefined || a === undefined) return undefined;
	if (b === undefined) return source.dimensions.find((d) => d.id === member);
	const join = source.joins.find((j) => j.name === a);
	const target = meta?.sources.find((s) => s.name === join?.source);
	return target?.dimensions.find((d) => d.id === `${target.name}.${b}`);
}

/**
 * What the model says about each filter control's field: its type (a text list, a number, a yes
 * or no), value tones, number buckets and unit. A filter bar draws the right picker from it, with
 * nothing configured by the host. Undefined while loading, or for a viewer the meta is not open to.
 */
export function useFilterFields(
	controls: readonly Control[],
): Readonly<Record<string, MetaMember | undefined>> {
	const { client } = useDashboards();
	const { data } = useSWR(["dd-meta"], () => client.meta());
	return Object.fromEntries(
		controls.map((c) => [c.id, c.kind === "filter" ? fieldOf(data, c.member) : undefined]),
	);
}
