import type { DashboardListProps, DashboardProps, ExploreProps } from "@derive-to/dashboards-react";
import { type PropType, toRaw } from "vue";
import type { Settings } from "./parts";

// The Vue props of each component, declared from the React component's own props and held to
// them by the compiler: a prop React gains and Vue lacks, a prop Vue has that React does not
// take, or a prop of another type, does not compile. A callback is a prop named `on...`, which
// a Vue template may write as a listener (`@view-change`), and is passed to React only when the
// host gave it: to React, a callback given is not the same as none (with `onItem`, a click no
// longer follows its link).

/** A prop's own type, without the undefined of one left out. */
type Value<P, K extends keyof P> = Exclude<P[K], undefined>;

/**
 * How one prop is declared. A boolean left out must stay undefined: Vue would read it as
 * false, and to React `editable` left out means it may be edited. So must a prop of any type
 * (a context), and a prop that may be a boolean or something else (`local`, `filterBar`).
 */
type Declared<T> = [Extract<T, boolean>] extends [never]
	? unknown extends T
		? { type: PropType<T>; default: undefined }
		: { type: PropType<T> }
	: { type: PropType<T>; default: undefined };

/** A Vue prop for every prop of a React component, required where React requires it. */
type PropsOf<P> = {
	[K in keyof P]-?: Partial<Pick<P, K>> extends Pick<P, K>
		? Declared<Value<P, K>>
		: Declared<Value<P, K>> & { required: true };
};

/**
 * A prop of type `T`, checked when the page runs as one of `kind` (a function, an object).
 * Vue types a prop by the constructor it is checked with, which cannot say a function's
 * signature or an object's shape, so every prop that has one says it here.
 */
export function prop<T>(kind: PropType<unknown>): { type: PropType<T> } {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the constructor checks the kind of value; `PropsOf` holds `T` to the React component's own prop
	return { type: kind as PropType<T> };
}

type Board = DashboardProps;

export const dashboardProps = {
	id: { type: String, required: true },
	leadWidget: { type: String },
	refreshKey: prop<Value<Board, "refreshKey">>([String, Number]),
	editable: { type: Boolean, default: undefined },
	starterLayout: { type: Boolean, default: undefined },
	view: prop<Value<Board, "view">>(Object),
	shell: prop<Value<Board, "shell">>(Object),
	onViewChange: prop<Value<Board, "onViewChange">>(Function),
	linkDropped: prop<Value<Board, "linkDropped">>(Array),
	linkFor: prop<Value<Board, "linkFor">>(Function),
	tiles: prop<Value<Board, "tiles">>(String),
	tileHeight: prop<Value<Board, "tileHeight">>(String),
	// Vue reads a boolean left out as false, which here is a page with no filter bar.
	filterBar: { ...prop<Value<Board, "filterBar">>([Object, Boolean]), default: undefined },
	onPublish: prop<Value<Board, "onPublish">>(Function),
	onRestore: prop<Value<Board, "onRestore">>(Function),
	onRemoved: prop<Value<Board, "onRemoved">>(Function),
	onCopied: prop<Value<Board, "onCopied">>(Function),
	itemLinks: prop<Value<Board, "itemLinks">>(Object),
	itemHref: prop<Value<Board, "itemHref">>(Function),
	onItem: prop<Value<Board, "onItem">>(Function),
	canOpen: prop<Value<Board, "canOpen">>(Function),
	renderItem: prop<Value<Board, "renderItem">>(Function),
	drill: { ...prop<Value<Board, "drill">>(Boolean), default: undefined },
	// A boolean or a React component; left out, it stays undefined.
	header: { ...prop<Value<Board, "header">>([Boolean, Function, Object]), default: undefined },
	addWidget: prop<Value<Board, "addWidget">>([Function, Object]),
	builder: prop<Value<Board, "builder">>(Object),
	onDrill: prop<Value<Board, "onDrill">>(Function),
	// An element is an object to Vue's check; `null` passes a prop that is not required.
	panelIn: prop<Value<Board, "panelIn">>(Object),
	startEditing: { type: Boolean, default: undefined },
	inView: { type: String },
	onExplore: prop<Value<Board, "onExplore">>(Function),
} satisfies PropsOf<Board>;

type List = DashboardListProps;

export const listProps = {
	current: { type: String },
	onOpen: { ...prop<Value<List, "onOpen">>(Function), required: true },
	linkFor: prop<Value<List, "linkFor">>(Function),
} satisfies PropsOf<List>;

type Exploring = ExploreProps;

export const exploreProps = {
	state: prop<Value<Exploring, "state">>(Object),
	chart: prop<Value<Exploring, "chart">>(Object),
	onStateChange: prop<Value<Exploring, "onStateChange">>(Function),
	from: prop<Value<Exploring, "from">>(Object),
	onOpenDashboard: prop<Value<Exploring, "onOpenDashboard">>(Function),
	link: prop<Value<Exploring, "link">>(Function),
	starts: prop<Value<Exploring, "starts">>(Array),
	builder: prop<Value<Exploring, "builder">>(Object),
} satisfies PropsOf<Exploring>;

/** What a context may be: any JSON value. */
const CONTEXT_TYPES: PropType<unknown> = [Object, Array, String, Number, Boolean];

export const settingsProps = {
	motion: prop<Value<Settings, "motion">>([String, Object]),
	client: { ...prop<Value<Settings, "client">>(Object), required: true },
	// Any JSON value (Vue lets null through a prop that is not required). Left out, it stays
	// undefined: Vue would read a boolean prop left out as false.
	context: { type: CONTEXT_TYPES, default: undefined },
	kinds: prop<Value<Settings, "kinds">>(Array),
	renderers: prop<Value<Settings, "renderers">>(Object),
	locale: { type: String },
	percentPlaces: { type: Number },
	messages: prop<Value<Settings, "messages">>(Object),
	viewerKey: { type: String },
	memory: prop<Value<Settings, "memory">>(Object),
	deferTiles: { type: Boolean, default: undefined },
	csv: { type: Boolean, default: undefined },
	notes: { type: Boolean, default: undefined },
	authorName: prop<Value<Settings, "authorName">>(Function),
	// A React component is a function, or an object (one made by `memo` or `forwardRef`).
	link: prop<Value<Settings, "link">>([Function, Object]),
	components: prop<Value<Settings, "components">>(Object),
	dashboards: prop<Value<Settings, "dashboards">>(Object),
	tiles: prop<Value<Settings, "tiles">>(Object),
	// A response or its promise, both objects to Vue.
	opening: prop<Value<Settings, "opening">>(Object),
	navigate: prop<Value<Settings, "navigate">>(Function),
	// A boolean or the options; left out, it stays undefined (Vue would read it as false, also off).
	local: { ...prop<Value<Settings, "local">>([Boolean, Object]), default: undefined },
} satisfies PropsOf<Settings>;

/** Props as `given` leaves them: one Vue holds as undefined is one that may be absent. */
type Given<P> = {
	[K in keyof P as undefined extends P[K] ? K : never]?: Exclude<P[K], undefined>;
} & { [K in keyof P as undefined extends P[K] ? never : K]: P[K] };

/**
 * The props a host gave, as React takes them. One left out is absent, where Vue holds it as
 * undefined. Each value is the host's own and not Vue's reactive view of it, so the view React
 * handed to `onViewChange` comes back to it as the same object.
 */
export function given<P extends object>(props: P): Given<P> {
	const kept = Object.keys(props).flatMap((key) => {
		const value: unknown = Reflect.get(props, key);
		return value === undefined ? [] : [[key, toRaw(value)] as const];
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same props under the same names, less the ones left out
	return Object.fromEntries(kept) as Given<P>;
}
