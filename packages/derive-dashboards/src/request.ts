import type {
	Calendar,
	DashOptions,
	Doc,
	Principal,
	Viewer,
	WeekStart,
} from "@derive-to/dashboards-core";
import { ZONE_HEADER } from "@derive-to/dashboards-core";
import { HttpError } from "./http";
import { answersOf, onceEach } from "./once";
import { forHost, scopeOf } from "./scope";

/** The signed-in viewer a request runs as; anything else is a 401. */
export function userOf(principal: Principal | null): Principal & { viewer: Viewer } {
	if (principal?.channel !== "user") throw new HttpError(401, "UNAUTHORIZED", "Sign in first.");
	return principal;
}

/** The request's one `now`: the host's clock, which tests and samples pin. */
export function nowOf(options: DashOptions): Date {
	return options.now?.() ?? new Date();
}

/** A zone the runtime knows; anything else is left out rather than thrown on. */
function knownZone(zone: string | undefined): string | undefined {
	if (zone === undefined) return undefined;
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0);
		return zone;
	} catch {
		return undefined;
	}
}

/**
 * The zone a viewer switched to for themselves (`ZONE_HEADER`), where the host lets viewers
 * switch: a known zone, or none.
 */
const switchedZone = (options: DashOptions, request?: Request) =>
	options.time?.viewerZone === true
		? knownZone(request?.headers.get(ZONE_HEADER) ?? undefined)
		: undefined;

const weekStarts = onceEach<WeekStart>();

/** The week start the host gave, read once for this request (with its context) when it gave how to read it; Monday else. */
function weekStartOf(
	given: WeekStart | ((at: { request?: Request; context: never }) => WeekStart) | undefined,
	request?: Request,
): WeekStart {
	if (typeof given !== "function") return given ?? 1;
	const context = forHost(scopeOf(request).context);
	return request === undefined
		? given({ context })
		: weekStarts(answersOf(request), "week", () => given({ request, context }));
}

/**
 * The request's calendar. The standard view is one zone for everyone who opens a dashboard: its
 * own, then the host's, then UTC. Where the host sets `time.viewerZone`, a viewer may switch to
 * their own zone for themselves (`ZONE_HEADER` on their requests); nobody else's view changes.
 */
export function calendarOf(options: DashOptions, doc?: Doc, request?: Request): Calendar {
	const { time } = options;
	return {
		timezone: switchedZone(options, request) ?? doc?.scope.timezone ?? time?.timezone ?? "UTC",
		weekStart: weekStartOf(time?.weekStart, request),
		fiscalYearStartMonth: time?.fiscalYearStartMonth ?? 1,
	};
}
