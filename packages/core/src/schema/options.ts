import { z } from "zod";
import { isZone } from "../time/temporal";
import type { DashOptions } from "../types/options";
import { MIN_SECRET_BYTES, type StartIssue } from "../types/options-check";
import type { Viewer } from "../types/viewer";
import { either, map, pathOf, strict } from "./strict";

// `deriveDashboards`' options as one schema, `strict` at every depth like every schema of input.
// `ShapeOf` holds each object's keys to `DashOptions` (a key in one and not the other does not
// compile), and `satisfies` the whole.

type ShapeOf<T> = { readonly [K in keyof Required<T>]: z.ZodType<T[K]> };
type Opt<K extends keyof DashOptions> = NonNullable<DashOptions[K]>;

const isFunction = (v: unknown) => typeof v === "function";
const isObject = (v: unknown): v is object => typeof v === "object" && v !== null;
/** A value of the host's own, checked only as far as `test` can before it is used. */
const given = <T>(test: (v: unknown) => boolean, error: string) => z.custom<T>(test, { error });
const fn = <T>(what: string) => given<T>(isFunction, `${what} is a function.`);

/** A whole number from `min` to `max`, refused in words that say so. */
function whole(min: number, max = Number.MAX_SAFE_INTEGER, unit = "") {
	const error = `A whole number${unit}, ${max < Number.MAX_SAFE_INTEGER ? `${min} to ${max}` : `at least ${min}`}.`;
	return z.number({ error }).int({ error }).min(min, { error }).max(max, { error });
}
const seconds = z.number({ error: "A number of seconds, 0 or more." }).min(0);
const bytes = (text: string) => new TextEncoder().encode(text).length;

const query = strict({
	deadlineMs: whole(1).exactOptional(),
	maxRows: whole(1).exactOptional(),
	maxBatch: whole(1).exactOptional(),
	concurrency: whole(1).exactOptional(),
	batchWaitMs: whole(0).exactOptional(),
	shareReads: z.array(z.string().min(1)).readonly().exactOptional(),
	slices: z.boolean().exactOptional(),
} satisfies ShapeOf<Opt<"query">>);
const cache = strict({
	ttl: seconds.exactOptional(),
	staleTtl: seconds.exactOptional(),
	quantum: whole(1, Number.MAX_SAFE_INTEGER, " of seconds").exactOptional(),
} satisfies ShapeOf<Opt<"cache">>);
const time = strict({
	timezone: z.string().refine(isZone, { error: "Not a known time zone." }).exactOptional(),
	viewerZone: z.boolean().exactOptional(),
	weekStart: z
		.union([
			z.literal([0, 1, 6], { error: "A week starts on day 0, 1 or 6." }),
			fn<(at: { request?: Request; context: never }) => 0 | 1 | 6>("A week start read per request"),
		])
		.exactOptional(),
	fiscalYearStartMonth: whole(1, 12).exactOptional(),
} satisfies ShapeOf<Opt<"time">>);
const access = strict({
	can: fn<DashOptions["access"]["can"]>("`access.can`"),
	sensitive:
		fn<NonNullable<DashOptions["access"]["sensitive"]>>("`access.sensitive`").exactOptional(),
	everyRead: z.boolean().exactOptional(),
} satisfies ShapeOf<DashOptions["access"]>);
type Tasks = NonNullable<Opt<"advanced">["backgroundTasks"]>;
const advanced = strict({
	backgroundTasks: strict({
		handler: fn<Tasks["handler"]>("`advanced.backgroundTasks.handler`"),
	} satisfies ShapeOf<Tasks>).exactOptional(),
} satisfies ShapeOf<Opt<"advanced">>);
const compose = strict({
	optOutDrops: z
		.array(z.enum(["dashboard", "viewer"]))
		.readonly()
		.exactOptional(),
	datePrecedence: z
		.array(z.enum(["widget_keep", "viewer", "scope", "query"]))
		.readonly()
		.exactOptional(),
	unfit: z.enum(["refuse", "drop_and_report"]).exactOptional(),
	required: fn<NonNullable<Opt<"compose">["required"]>>("`compose.required`").exactOptional(),
} satisfies ShapeOf<Opt<"compose">>);

/** Every option `deriveDashboards` takes. */
export const dashOptionsSchema = strict({
	basePath: z.string().exactOptional(),
	database: given<Opt<"database">>(
		(v) => isObject(v) || isFunction(v),
		"`database` is a store or a function giving one.",
	).exactOptional(),
	resolveDocument: fn<Opt<"resolveDocument">>("`resolveDocument`").exactOptional(),
	mirror: strict({
		moved: fn<Opt<"mirror">["moved"]>("`mirror.moved`"),
		waiting: fn<Opt<"mirror">["waiting"]>("`mirror.waiting`"),
		lock: fn<Opt<"mirror">["lock"]>("`mirror.lock`"),
		earlier: fn<NonNullable<Opt<"mirror">["earlier"]>>("`mirror.earlier`").exactOptional(),
		changes: fn<Opt<"mirror">["changes"]>("`mirror.changes`"),
		saved: fn<Opt<"mirror">["saved"]>("`mirror.saved`"),
		deleted: fn<Opt<"mirror">["deleted"]>("`mirror.deleted`"),
	} satisfies ShapeOf<Opt<"mirror">>).exactOptional(),
	queryLog: z.boolean().exactOptional(),
	dashboards: z
		.array(given<Opt<"dashboards">[number]>(isObject, "A code dashboard is an object."))
		.readonly()
		.exactOptional(),
	hosted: strict({
		get: fn<NonNullable<Opt<"hosted">>["get"]>("`hosted.get`"),
	} satisfies ShapeOf<NonNullable<Opt<"hosted">>>).exactOptional(),
	widgetKinds: z.array(z.string().min(1)).readonly().exactOptional(),
	rendererKinds: z.array(z.string().min(1)).readonly().exactOptional(),
	kinds: z
		.array(
			given<Opt<"kinds">[number]>(
				(v) =>
					isObject(v) && isObject(Reflect.get(v, "options")) && isFunction(Reflect.get(v, "start")),
				"A kind is what `defineKind(name, { … })` returns.",
			),
		)
		.readonly()
		.exactOptional(),
	model: given<DashOptions["model"]>(isObject, "`model` is an object."),
	connections: given<DashOptions["connections"]>(isObject, "`connections` is an object."),
	viewer: fn<DashOptions["viewer"]>("`viewer`"),
	context: strict({
		schema: given<NonNullable<Opt<"context">>["schema"]>(
			(v) => isObject(v) && isObject(Reflect.get(v, "~standard")),
			"`context.schema` is a Standard Schema (zod, valibot, arktype).",
		),
		resolve:
			fn<NonNullable<NonNullable<Opt<"context">>["resolve"]>>("`context.resolve`").exactOptional(),
		cacheable: z.boolean().exactOptional(),
	} satisfies ShapeOf<NonNullable<Opt<"context">>>).exactOptional(),
	secret: z
		.string()
		.refine((text) => bytes(text) >= MIN_SECRET_BYTES, {
			error: (i) =>
				`\`secret\` is ${bytes(String(i.input))} bytes long; a key needs at least ${MIN_SECRET_BYTES} (openssl rand -base64 32).`,
		})
		.exactOptional(),
	access,
	plugins: z
		.array(given<Opt<"plugins">[number]>(isObject, "A plugin is an object."))
		.readonly()
		.exactOptional(),
	query: query.exactOptional(),
	cache: cache.exactOptional(),
	secondaryStorage: given<Opt<"secondaryStorage">>(
		(v) => isObject(v) && ["get", "set", "delete"].every((m) => isFunction(Reflect.get(v, m))),
		"`secondaryStorage` has get, set and delete functions.",
	).exactOptional(),
	onError: fn<Opt<"onError">>("`onError`").exactOptional(),
	advanced: advanced.exactOptional(),
	time: time.exactOptional(),
	now: fn<Opt<"now">>("`now`").exactOptional(),
	compose: compose.exactOptional(),
	trustedOrigins: z.array(z.string()).readonly().exactOptional(),
	itemLinks: map(z.string()).readonly().exactOptional(),
	drill: z.boolean().exactOptional(),
} satisfies ShapeOf<DashOptions>) satisfies z.ZodType<DashOptions>;

const text = (what: string) => z.string({ error: `${what} is a string.` });

/**
 * What a host's `viewer()` returns for a signed-in person, checked on every request: a wrong
 * shape (a JavaScript host, an `any` session) is refused by the field, never read as nobody.
 */
export const viewerSchema = strict({
	id: text("The viewer's id").min(1, { error: "The viewer's id is empty." }),
	tenant: map(text("A tenant value")).exactOptional(),
	roles: z.array(text("A role")).readonly().exactOptional(),
	attributes: map(
		either([text("An attribute"), z.array(text("An attribute")).readonly()]),
	).exactOptional(),
	timezone: z.string().refine(isZone, { error: "Not a known time zone." }).exactOptional(),
	locale: text("`locale`").exactOptional(),
	agent: strict({ for: text("`agent.for`") }).exactOptional(),
} satisfies ShapeOf<Viewer>) satisfies z.ZodType<Viewer>;

/** What is wrong with `deriveDashboards`' options, each problem at its path. */
export function dashOptionIssues(options: unknown): StartIssue[] {
	const result = dashOptionsSchema.safeParse(options);
	return (result.error?.issues ?? []).map((issue) => ({
		path: pathOf(issue),
		message: issue.message,
	}));
}
