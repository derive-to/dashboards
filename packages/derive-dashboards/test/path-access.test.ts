import { defineModel, type Resource, type Viewer } from "@derive-to/dashboards-core";
import { expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

const can = (viewer: Viewer, _verb: string, resource: Resource) =>
	viewer.id !== "u3" || resource.kind !== "source" || resource.id !== "project";

it("lists and reads a named path only when the viewer can read every source", async () => {
	const { options, statements } = fixtureOptions();
	const task = options.model.sources.task;
	const link = (to: string) => ({ to, on: [["id", "id"]], relationship: "one_to_one" }) as const;
	const model = defineModel({
		...options.model,
		sources: {
			task: {
				...task,
				joins: { project: link("project") },
				paths: { region: { to: "area", via: ["project", "area"] } },
			},
			project: { ...task, joins: { area: link("area") } },
			area: task,
		},
	});
	const query = {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.count" }],
		dimensions: [{ id: "d1", member: "task.region.status" }],
	};
	const { handler } = deriveDashboards({
		...options,
		model,
		access: { can },
	});
	expect((await call("/query/run", "narrow", { query }, { handler })).status).toBe(403);
	expect(statements()).toBe(0);
	expect((await call("/query/run", "admin", { query }, { handler })).status).toBe(200);
	const meta = async (viewer: string) => (await call("/meta", viewer, undefined, { handler })).body;
	expect(await meta("admin")).toMatchObject({
		sources: [
			{ name: "task", joins: [{ name: "project" }, { name: "region", source: "area" }] },
			{ name: "project" },
			{ name: "area" },
		],
	});
	expect(await meta("narrow")).toMatchObject({
		sources: [{ name: "task", joins: [] }, { name: "area" }],
	});
});
