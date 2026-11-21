import { CONTRACT_VERSION } from "@derive-to/dashboards-core";
import { answerSchemas, tileLineSchema } from "@derive-to/dashboards-core/schema";
import { describe, expect, it } from "vitest";
import { createDashboardsClient } from "../src/index";

/** A server that answers every request with `body`, stamped with `contract`. */
const server = (body: unknown, contract: string | null = CONTRACT_VERSION): typeof fetch => {
	const headers = new Headers({ "content-type": "application/json" });
	if (contract !== null) headers.set("dd-contract", contract);
	return () => Promise.resolve(new Response(JSON.stringify(body), { headers }));
};

const schemas = { answers: answerSchemas, tileLine: tileLineSchema };
const listed = { dashboards: [{ id: "d1", title: "Ops", version: 1 }], can: { create: false } };

describe("reading the server's answers", () => {
	it("refuses a server from another release, whatever its answer holds", async () => {
		const client = createDashboardsClient({ fetch: server(listed, "0123456789abcdef") });
		await expect(client.listDashboards()).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
	});

	it("says no handler answered when the path is the host's own not-found, not a release mismatch", async () => {
		const notFound = () => Promise.resolve(new Response("<h1>Not found</h1>", { status: 404 }));
		const client = createDashboardsClient({ baseURL: "/api/dash", fetch: notFound });
		const failure: unknown = await client.listDashboards().catch((error: unknown) => error);
		expect(failure).toMatchObject({ code: "NO_HANDLER" });
		expect(String(failure)).toMatch(/Mount the handler at that path, or set the client's baseURL/u);
	});

	it.each([
		[401, /sign-in layer turning away a session that ended/u],
		[403, /sign-in layer turning away a session that ended/u],
		[429, /could not answer just now/u],
		[502, /could not answer just now/u],
	])(
		"does not send whoever set the page up to fix a mount that is fine: a %s",
		async (status, says) => {
			const other = () => Promise.resolve(new Response("<h1>No</h1>", { status }));
			const client = createDashboardsClient({ baseURL: "/api/dash", fetch: other });
			const failure: unknown = await client.listDashboards().catch((error: unknown) => error);
			expect(failure).toMatchObject({ code: "NO_HANDLER", status });
			expect(String(failure)).toMatch(says);
			expect(String(failure)).not.toMatch(/Mount the handler at that path, or set/u);
		},
	);

	it("reads an answer that fits, with schemas and without", async () => {
		const checked = createDashboardsClient({ fetch: server(listed), schemas });
		await expect(checked.listDashboards()).resolves.toEqual(listed);
		const plain = createDashboardsClient({ fetch: server(listed) });
		await expect(plain.listDashboards()).resolves.toEqual(listed);
	});

	it("refuses an answer with no fingerprint unless schemas check it, saying how to fix it", async () => {
		const plain = createDashboardsClient({ fetch: server(listed, null) });
		await expect(plain.listDashboards()).rejects.toThrow(/Access-Control-Expose-Headers/u);
		const checked = createDashboardsClient({ fetch: server(listed, null), schemas });
		await expect(checked.listDashboards()).resolves.toEqual(listed);
	});

	it("refuses, with schemas, an answer of the wrong shape, naming the endpoint", async () => {
		const client = createDashboardsClient({ fetch: server({ dashboards: "none" }), schemas });
		const read = client.listDashboards();
		await expect(read).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
		await expect(read).rejects.toThrow(/\/dashboards\/list/u);
	});

	it("checks a library endpoint's answer read through call as its named method does", async () => {
		// An untyped client's call, by any path: the server's type is not given here.
		const callOf = (body: unknown) =>
			createDashboardsClient({ fetch: server(body), schemas }).call as (
				path: string,
			) => Promise<unknown>;
		await expect(callOf({ dashboards: "none" })("/dashboards/list")).rejects.toMatchObject({
			code: "CONTRACT_MISMATCH",
		});
		// A plugin's endpoint has no schema here: its answer comes as it is.
		await expect(callOf({ any: "shape" })("/plugins/mine")).resolves.toEqual({ any: "shape" });
	});
});
