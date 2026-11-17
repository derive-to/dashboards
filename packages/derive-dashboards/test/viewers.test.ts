import { describe, expect, it } from "vitest";
import { type BetterAuthSession, betterAuthViewer, sessionViewer } from "../src/index";

const request = (cookie?: string) =>
	new Request(
		"http://app.test/api/dashboards/meta",
		cookie === undefined ? {} : { headers: { cookie } },
	);

/** A better-auth stand-in: the session for a cookie that names a user and maybe an organization. */
const auth = {
	api: {
		getSession: ({ headers }: { headers: Headers }): Promise<BetterAuthSession | null> => {
			const [user, org] = (headers.get("cookie") ?? "").split(":");
			if (user === undefined || user === "") return Promise.resolve(null);
			return Promise.resolve({
				user: { id: user, role: "admin" },
				session: { activeOrganizationId: org === undefined || org === "" ? null : org },
			});
		},
	},
};

describe("betterAuthViewer", () => {
	it("reads the person and their active organization as the tenant", async () => {
		const viewer = betterAuthViewer(auth, {
			tenant: "org",
			roles: (s) => [String(s.user["role"])],
		});
		expect(await viewer(request("u1:acme"))).toEqual({
			id: "u1",
			tenant: { org: "acme" },
			roles: ["admin"],
		});
	});

	it("is no viewer when signed out, or signed in with no organization picked", async () => {
		const viewer = betterAuthViewer(auth, { tenant: "org" });
		expect(await viewer(request())).toBeNull();
		expect(await viewer(request("u1:"))).toBeNull();
	});

	it("needs no tenant in an app of one tenant", async () => {
		expect(await betterAuthViewer(auth)(request("u1:"))).toEqual({ id: "u1" });
	});
});

/** A cookie of `id/org` names the person and their organization; either may be empty. */
const fromCookie = sessionViewer(
	(r: Request) => r.headers.get("cookie"),
	(cookie) => {
		const [id, org] = cookie.split("/");
		return { id, tenant: { org } };
	},
);

describe("sessionViewer", () => {
	it("refuses an empty id and an empty tenant value, and lets a session error through", async () => {
		const viewer = fromCookie;
		expect(await viewer(request("u2/acme"))).toEqual({ id: "u2", tenant: { org: "acme" } });
		expect(await viewer(request("/acme"))).toBeNull();
		expect(await viewer(request("u2/"))).toBeNull();
		const broken = sessionViewer(
			() => Promise.reject(new Error("session store down")),
			() => ({ id: "x" }),
		);
		await expect(broken(request("u1"))).rejects.toThrow("session store down");
	});
});
