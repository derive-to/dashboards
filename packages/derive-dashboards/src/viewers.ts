import type { Viewer } from "@derive-to/dashboards-core";

type Awaitable<T> = T | Promise<T>;

/** A tenant value as a session holds it: missing until, say, an organization is picked. */
type TenantValues = Record<string, string | null | undefined>;

/** What a session gives the viewer, beyond its id. Every part is optional. */
export type SessionViewerParts = {
	tenant?: TenantValues;
	roles?: readonly string[];
	attributes?: Viewer["attributes"];
	timezone?: Viewer["timezone"];
	locale?: string;
};

/** The tenant values when every one is there, else null. */
function filled(tenant: TenantValues): Record<string, string> | null {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(tenant)) {
		if (typeof value !== "string" || value === "") return null;
		out[key] = value;
	}
	return out;
}

/**
 * The viewer, or null when a part the model needs is missing: an empty id, or a tenant key
 * whose value is not there. A signed-in person with no organization picked is no viewer, so
 * every request is refused rather than read without a tenant.
 */
function complete(id: string | null | undefined, parts: SessionViewerParts): Viewer | null {
	if (typeof id !== "string" || id === "") return null;
	const tenant = parts.tenant === undefined ? undefined : filled(parts.tenant);
	if (tenant === null) return null;
	return {
		id,
		...(tenant === undefined ? {} : { tenant }),
		...(parts.roles === undefined ? {} : { roles: parts.roles }),
		...(parts.attributes === undefined ? {} : { attributes: parts.attributes }),
		...(parts.timezone === undefined ? {} : { timezone: parts.timezone }),
		...(parts.locale === undefined ? {} : { locale: parts.locale }),
	};
}

/**
 * A `viewer` from any session library: `read` finds the session of a request (null when signed
 * out), `to` says who it is. A session without an id or without a value for a tenant key is no
 * viewer. An error reading the session is not hidden as "signed out": it answers 500.
 *
 * @example
 * viewer: sessionViewer(
 *   (request) => getSession(request),
 *   (session) => ({ id: session.userId, tenant: { org: session.orgId } }),
 * )
 */
export function sessionViewer<S>(
	read: (request: Request) => Awaitable<S | null | undefined>,
	to: (
		session: S,
		request: Request,
	) => Awaitable<{ id: string | null | undefined } & SessionViewerParts>,
): (request: Request) => Promise<Viewer | null> {
	return async (request) => {
		const session = await read(request);
		if (session === null || session === undefined) return null;
		const { id, ...parts } = await to(session, request);
		return complete(id, parts);
	};
}

/** The part of a better-auth instance the viewer reads: `auth.api.getSession`. */
export type BetterAuthSession = {
	user: { id: string } & Record<string, unknown>;
	session: { activeOrganizationId?: string | null } & Record<string, unknown>;
};
export type BetterAuthLike<S extends BetterAuthSession = BetterAuthSession> = {
	api: { getSession(input: { headers: Headers }): Promise<S | null> };
};

/**
 * A `viewer` from a better-auth instance. With the organization plugin, the tenant is the
 * session's active organization by default when you name its key (`tenant: "org"`); a person
 * who has not picked one is no viewer. Pass a function for anything else.
 *
 * @example
 * viewer: betterAuthViewer(auth, { tenant: "org" })
 * viewer: betterAuthViewer(auth, { tenant: (s) => ({ org: s.session.activeOrganizationId }), roles: (s) => [String(s.user.role)] })
 */
export function betterAuthViewer<S extends BetterAuthSession>(
	auth: BetterAuthLike<S>,
	options: {
		tenant?: string | ((session: S) => TenantValues);
		roles?: (session: S) => readonly string[];
		attributes?: (session: S) => Viewer["attributes"];
	} = {},
): (request: Request) => Promise<Viewer | null> {
	const { tenant, roles, attributes } = options;
	return sessionViewer(
		(request) => auth.api.getSession({ headers: request.headers }),
		(session) => ({
			id: session.user.id,
			...(tenant === undefined
				? {}
				: {
						tenant:
							typeof tenant === "string"
								? { [tenant]: session.session.activeOrganizationId }
								: tenant(session),
					}),
			...(roles === undefined ? {} : { roles: roles(session) }),
			...(attributes === undefined ? {} : { attributes: attributes(session) }),
		}),
	);
}
