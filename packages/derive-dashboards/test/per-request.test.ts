import type { Resource, Verb, Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards, perRequest } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/** The kinds of thing each person may read, as a host's own table of rules says. */
const RULES: Record<string, readonly string[]> = { u1: ["dashboard", "source", "member"] };

const requestTo = (path = "") => new Request(`http://app.test/${path}`);

describe("perRequest", () => {
	it("loads once for each request and arguments, on its way too, and afresh for the next", async () => {
		const loads: string[] = [];
		const load = perRequest(async (_request, id: string, all: boolean) => {
			loads.push(`${id} ${String(all)}`);
			await Promise.resolve();
			return loads.length;
		});
		const request = requestTo();
		const [a, again] = await Promise.all([load(request, "u1", true), load(request, "u1", true)]);
		expect(a).toBe(again);
		await load(request, "u2", true);
		await load(request, "u1", false);
		expect(loads).toEqual(["u1 true", "u2 true", "u1 false"]);
		await load(requestTo(), "u1", true);
		expect(loads).toHaveLength(4);
	});

	it("gives the same failure to all who asked, and lets the next request try again", async () => {
		const answers = [
			() => Promise.reject<string>(new Error("no database")),
			() => Promise.resolve("rules"),
		].values();
		const load = perRequest(() => {
			return answers.next().value?.();
		});
		const request = requestTo();
		await expect(load(request)).rejects.toThrow("no database");
		await expect(load(request)).rejects.toThrow("no database");
		await expect(load(requestTo())).resolves.toBe("rules");
	});

	it("keeps nothing where there is no request", async () => {
		let loads = 0;
		const load = perRequest(() => Promise.resolve(++loads));
		const start: { request?: Request } = {};
		await load(start.request);
		await expect(load(start.request)).resolves.toBe(2);
	});

	it("reads a host's rules once however many widgets ask", async () => {
		const { options } = fixtureOptions();
		let loads = 0;
		const rulesOf = perRequest((_request, viewerId: string) => {
			loads++;
			return Promise.resolve(new Set(RULES[viewerId]));
		});
		const { handler } = deriveDashboards({
			...options,
			access: {
				everyRead: true,
				can: async (viewer: Viewer, _verb: Verb, resource: Resource, at) =>
					(await rulesOf(at?.request, viewer.id)).has(resource.kind),
			},
		});
		const tiles = Array.from({ length: 30 }, () => ({ widgetId: "byStatus" }));
		const body = { dashboardId: "default:tasks", tiles };
		const answered = await call("/dashboards/tiles", "admin", body, { handler });
		expect(answered.body.results.filter((r) => r.error === undefined)).toHaveLength(30);
		expect(loads).toBe(1);
	});
});
