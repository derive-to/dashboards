import { fields, nearest } from "../model/validate/fields";
import type { CompositionPolicy } from "../query/compose";
import { LIBRARY_WIDGET_KINDS } from "./dashboard";
import type { DashOptions } from "./options";

// What `deriveDashboards` checks of its options when the server starts, beyond what the type
// checker can: a key the type does not have (a literal spread from elsewhere, or JavaScript),
// a secret too short to be a key, and a code dashboard's widget of a kind no renderer draws.

/** Every key of `T`, optional ones too: a table written against it can neither miss one nor add one. */
type EveryField<T> = { readonly [K in keyof Required<T>]: true };

// The options as a table the type checker holds to `DashOptions`: a key added to the type and
// not here, or here and not in the type, does not compile. `deriveDashboards` refuses any other
// key at start, so a misspelt option is named instead of read as absent.
const ACCESS = { can: true, sensitive: true } as const satisfies EveryField<DashOptions["access"]>;
const QUERY = {
	deadlineMs: true,
	maxRows: true,
	maxBatch: true,
	concurrency: true,
} as const satisfies EveryField<NonNullable<DashOptions["query"]>>;
const CACHE = { ttl: true, staleTtl: true, quantum: true } as const satisfies EveryField<
	NonNullable<DashOptions["cache"]>
>;
const TIME = {
	timezone: true,
	weekStart: true,
	fiscalYearStartMonth: true,
} as const satisfies EveryField<NonNullable<DashOptions["time"]>>;
const ADVANCED = { backgroundTasks: true } as const satisfies EveryField<
	NonNullable<DashOptions["advanced"]>
>;
const COMPOSE = {
	optOutDrops: true,
	datePrecedence: true,
	unfit: true,
	required: true,
} as const satisfies EveryField<CompositionPolicy>;
const OPTIONS = {
	basePath: true,
	database: true,
	queryLog: true,
	dashboards: true,
	widgetKinds: true,
	model: true,
	connections: true,
	viewer: true,
	secret: true,
	access: true,
	plugins: true,
	query: true,
	cache: true,
	secondaryStorage: true,
	onError: true,
	advanced: true,
	time: true,
	now: true,
	compose: true,
	trustedOrigins: true,
	itemLinks: true,
	drill: true,
} as const satisfies EveryField<DashOptions>;

const keysOf = (table: object) => Object.keys(table);

const checkOptions = fields("deriveDashboards' options", keysOf(OPTIONS), {
	access: fields("access", keysOf(ACCESS)),
	query: fields("query", keysOf(QUERY)),
	cache: fields("cache", keysOf(CACHE)),
	time: fields("time", keysOf(TIME)),
	advanced: fields("advanced", keysOf(ADVANCED)),
	compose: fields("compose", keysOf(COMPOSE)),
});

/** The shortest `secret` taken: as many bytes as the 256-bit keys made from it. */
export const MIN_SECRET_BYTES = 32;

function secretProblems(secret: unknown): string[] {
	if (secret === undefined) return [];
	if (typeof secret !== "string") return ["`secret` is text, such as `openssl rand -base64 32`."];
	const bytes = new TextEncoder().encode(secret).length;
	return bytes >= MIN_SECRET_BYTES
		? []
		: [
				`\`secret\` is ${bytes} bytes long; a key needs at least ${MIN_SECRET_BYTES} (openssl rand -base64 32).`,
			];
}

/**
 * What is wrong with `deriveDashboards`' options, one line each: an option or nested option it
 * does not have (with the one most likely meant), and a secret too short to be a key.
 */
export function dashOptionProblems(options: unknown): string[] {
	const fieldProblems = checkOptions(options, []).map((issue) => {
		const parents = issue.path.slice(0, -1);
		return parents.length === 0 ? issue.message : `${parents.join(".")}: ${issue.message}`;
	});
	const secret: unknown =
		typeof options === "object" && options !== null ? Reflect.get(options, "secret") : undefined;
	return [...fieldProblems, ...secretProblems(secret)];
}

/**
 * Each code dashboard's widget whose kind no renderer draws: neither the library's nor one of
 * `widgetKinds`. Left alone it would be drawn as a table, with no word.
 */
export function widgetKindProblems(options: DashOptions): string[] {
	const kinds = [...LIBRARY_WIDGET_KINDS, ...(options.widgetKinds ?? [])];
	return (options.dashboards ?? []).flatMap(({ key, document: doc }) =>
		Object.entries(doc.widgets)
			.filter(([, widget]) => !kinds.includes(widget.kind))
			.map(([id, { kind }]) => {
				const near = nearest(kind, kinds);
				const meant = near === undefined ? "" : ` Did you mean "${near}"?`;
				return `The dashboard "${key}" has a widget "${id}" of kind "${kind}", which no renderer draws.${meant} The kinds are ${kinds.join(", ")}; add your own renderers' kinds to \`widgetKinds\`.`;
			}),
	);
}
