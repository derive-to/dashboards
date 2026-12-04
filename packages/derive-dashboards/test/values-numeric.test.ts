import { defineModel } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { deriveDashboards, queryProvider } from "../src/index";

// Ids a driver sends as numbers, named by a field beside them, are named by key; and a number
// field's keys are compared as the numbers they are.

const model = defineModel({
	version: 1,
	sources: {
		items: {
			in: "qp",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				owner: { kind: "string", column: "owner", collation: "binary", shownAs: "ownerName" },
				points: { kind: "number", column: "points" },
				ownerName: { kind: "string", column: "owner_name", collation: "binary" },
			},
		},
	},
});

const headers = new Headers();

/** A server whose provider answers every read with these rows, and the filters it was asked. */
function serving(rows: unknown[][]) {
	const asked: unknown[] = [];
	const dash = deriveDashboards({
		model,
		connections: {
			qp: queryProvider({
				answer: (request) => {
					asked.push(request.query.filters);
					return Promise.resolve({ rows });
				},
			}),
		},
		secret: "test-secret-0123456789abcdef0123456789abcdef",
		viewer: () => ({ id: "u1" }),
		access: { can: () => true },
	});
	return { dash, asked };
}

describe("a field of numbers named by another", () => {
	it("is named by key where the driver sends its ids as numbers", async () => {
		const { dash } = serving([
			[101, "Ada", 5],
			[102, "Grace", 3],
		]);
		const page = await dash.api.memberValues({
			headers,
			body: { member: "items.owner", keys: ["101", "102"], limit: 10 },
		});
		expect(page).toMatchObject({ labels: { "101": "Ada", "102": "Grace" } });
	});

	it("asks a number field's keys as numbers, leaving out a key that is not one", async () => {
		const { dash, asked } = serving([[5, 1]]);
		await dash.api.memberValues({
			headers,
			body: { member: "items.points", keys: ["5", "x"], limit: 10 },
		});
		expect(JSON.stringify(asked.at(-1))).toContain('"values":[5]');
	});
});
