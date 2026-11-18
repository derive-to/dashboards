import { CONTRACT_VERSION } from "@derive-to/dashboards-core";
import { answerSchemas, tileLineSchema } from "@derive-to/dashboards-core/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { add, ask, handler, idOf, ready } from "./draft-fixture";

beforeAll(() => ready);

/** Every answer that did not fit its schema, by path, with why. */
const misfits: Record<string, unknown> = {};

/** Asks, and notes an answer that is refused or does not fit the contract's schema. */
async function fits(path: keyof typeof answerSchemas, viewer: string, body?: unknown) {
	const answer = await ask(path, viewer, body);
	const parsed = answerSchemas[path].safeParse(answer.body);
	if (answer.status !== 200 || !parsed.success)
		misfits[path] = { status: answer.status, issues: parsed.error?.issues, body: answer.body };
	return answer.body;
}

/** The problems of a stream of tile lines against the line schema. */
const lineProblems = (text: string) =>
	text
		.trim()
		.split("\n")
		.flatMap((l: string) => tileLineSchema.safeParse(JSON.parse(l)).error?.issues ?? []);

const tasks = { dashboardId: "default:tasks" };
const count = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
};

describe("the server's answers, at run time", () => {
	it("fit the contract's schemas, every endpoint the client reads", async () => {
		await fits("/meta", "admin");
		await fits("/meta/values", "admin", { member: "task.status" });
		await fits("/dashboards/list", "admin");
		await fits("/dashboards/get", "admin", tasks);
		await fits("/dashboards/control-values", "admin", { ...tasks, controlId: "status" });
		await fits("/dashboards/records", "admin", { ...tasks, widgetId: "byStatus" });
		await fits("/query/run", "admin", { query: count });
		await fits("/dashboards/draft/start", "admin", tasks);
		await fits("/dashboards/draft/apply", "admin", {
			...tasks,
			expectedRevision: 0,
			commands: [add("fit-1", "fit")],
		});
		await fits("/dashboards/draft/publish", "admin", {
			...tasks,
			expectedRevision: 1,
			requestId: "fit-p",
			head: 0,
		});
		await fits("/dashboards/versions", "admin", tasks);
		const made = await fits("/dashboards/new", "admin", { title: "Fit", requestId: "fit-n" });
		await fits("/dashboards/draft/discard", "admin", {
			dashboardId: idOf(made),
			expectedRevision: 0,
		});
		expect(misfits).toEqual({});
	});

	it("stream tile lines that fit, each answer stamped with the contract it keeps", async () => {
		const response = await handler(
			new Request("http://app.test/api/dashboards/dashboards/tiles", {
				method: "POST",
				headers: { "x-viewer": "admin" },
				body: JSON.stringify({ ...tasks, tiles: [{ widgetId: "byStatus" }] }),
			}),
		);
		expect(response.headers.get("dd-contract")).toBe(CONTRACT_VERSION);
		// A page on another origin can only read the stamp if the header is exposed.
		expect(response.headers.get("access-control-expose-headers")).toBe("dd-contract");
		expect(lineProblems(await response.text())).toEqual([]);
	});
});
