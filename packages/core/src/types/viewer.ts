import type { Awaitable, IanaZone } from "./primitives";

/**
 * The request header a viewer's switch to their own zone travels in (an IANA name), where the
 * host allows it (`time.viewerZone`). Only that viewer's answers change.
 */
export const ZONE_HEADER = "x-dashboards-zone";

/** The signed-in person a request runs as. The host builds it from its own session. */
export type Viewer = {
	id: string;
	/** One value per tenant key of the model, for example `{ org: "org_123" }`. None without keys. */
	tenant?: Record<string, string>;
	roles?: readonly string[];
	attributes?: Record<string, string | readonly string[]>;
	timezone?: IanaZone;
	locale?: string;
	/**
	 * Set when the caller is an agent rather than a person: the id of the person it acts for.
	 * It edits and publishes as itself, with whatever the host's `can` grants it, and history
	 * shows it as an agent.
	 */
	agent?: { for: string };
};

/** The tenant keys a model declares; none for a model of one tenant. */
export type TenantKeysOf<M> = M extends { tenant: { keys: readonly (infer K extends string)[] } }
	? K
	: never;

/**
 * The viewer a model's server reads: with tenant keys, a value for each is required, so a
 * `viewer()` that forgets one does not compile; with none, `tenant` stays optional.
 */
export type ViewerFor<M> = [TenantKeysOf<M>] extends [never]
	? Viewer
	: Viewer & { tenant: Record<TenantKeysOf<M>, string> };

/** `manage` includes `edit`; `edit` includes `view`. */
export type Verb = "view" | "edit" | "manage";

export type Resource =
	| {
			kind: "dashboard";
			id: string;
			/** Who made it, when it is stored; a built-in nobody has customized has none. */
			owner?: { id: string; kind: "user" | "agent" };
	  }
	| { kind: "source"; id: string }
	| { kind: "member"; id: string }
	/** The rows of a source as items: a drill's list. Ask yes for anyone who may view the source to keep it on. */
	| { kind: "records"; source: string }
	/** The viewer's tenant as a whole, asked to create a dashboard; in an app of one tenant, the app. */
	| { kind: "tenant" };

/** Decides access. It must answer; there is no "undefined means allow". */
/**
 * Whether a viewer may do this to that. `at` is the request it is asked for and the host's
 * context, for a host whose answer depends on what the viewer chose (a "view as").
 */
export type CanFn<C = unknown> = (
	viewer: Viewer,
	verb: Verb,
	resource: Resource,
	at?: { request: Request; context: C },
) => Awaitable<boolean>;

export type Channel = "user" | "public_link" | "server";

/**
 * Who a request runs as. Only the "user" channel has a viewer. Nothing invents a user id
 * for a public link or a server job.
 */
export type Principal =
	| { channel: "user"; viewer: Viewer }
	| { channel: "public_link"; tenant?: Record<string, string>; linkId: string }
	| { channel: "server"; tenant?: Record<string, string>; rule: string };

/** The tenant values a principal carries, whichever channel it is on. */
export function principalTenant(principal: Principal): Record<string, string> {
	return (principal.channel === "user" ? principal.viewer.tenant : principal.tenant) ?? {};
}
