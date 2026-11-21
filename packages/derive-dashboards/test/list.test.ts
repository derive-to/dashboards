import type { Doc } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, fixtureOptions } from "./fixture";

/** The fixture's dashboards, each described as given. */
const describedAs = (description: string) => {
	const { options } = fixtureOptions();
	// Typed as the wide `Doc`: the description is checked when the server starts, as any document.
	const dashboards: { key: string; document: Doc }[] | undefined = options.dashboards?.map((d) => ({
		...d,
		document: { ...d.document, meta: { ...d.document.meta, description } },
	}));
	return deriveDashboards({ ...options, dashboards });
};

const listed = async (description: string) =>
	(
		await call("/dashboards/list", "member", undefined, {
			handler: describedAs(description).handler,
		})
	).body;

describe("the dashboard list", () => {
	it("carries each dashboard's description, so a list can say what it shows", async () => {
		expect(await listed("Open work by status.")).toEqual({
			dashboards: [
				{ id: "default:tasks", title: "Tasks", description: "Open work by status.", version: 0 },
			],
			can: { create: false },
		});
	});

	it("leaves out a blank description", async () => {
		expect(await listed("  ")).toEqual({
			dashboards: [{ id: "default:tasks", title: "Tasks", version: 0 }],
			can: { create: false },
		});
	});
});
