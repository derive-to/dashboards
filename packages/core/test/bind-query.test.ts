import { describe, expect, it } from "vitest";
import { bindQueryViewer, bindViewer } from "../src/policy/bind-query";
import type { Principal } from "../src/types/viewer";

const ada: Principal = {
	channel: "user",
	viewer: { id: "ada", tenant: { org: "a" }, roles: ["sales"] },
};
const link: Principal = { channel: "public_link", linkId: "l1" };
const mine = { member: "deal.owner", op: "equals", viewer: "id" } as const;

describe("binding the viewer into a query's filters", () => {
	it("puts the viewer's values in place of each reference, at any depth", () => {
		expect(
			bindViewer(
				{ not: { all: [mine, { member: "deal.stage", op: "in", values: ["won"] }] } },
				ada,
			),
		).toEqual({
			not: {
				all: [
					{ member: "deal.owner", op: "equals", values: ["ada"] },
					{ member: "deal.stage", op: "in", values: ["won"] },
				],
			},
		});
		expect(bindViewer({ member: "deal.team", op: "in", viewer: "roles" }, ada)).toEqual({
			member: "deal.team",
			op: "in",
			values: ["sales"],
		});
	});

	it("matches no rows when a value is missing, even under a not", () => {
		expect(bindViewer({ not: mine }, link)).toEqual({ any: [] });
		expect(
			bindViewer({ member: "deal.region", op: "equals", viewer: "attributes.region" }, ada),
		).toEqual({ any: [] });
	});

	it("binds each measure's own filter too", () => {
		const query = bindQueryViewer(
			{
				kind: "aggregate",
				source: "deal",
				measures: [{ id: "m1", measure: "deal.count", filter: mine }],
			},
			ada,
		);
		expect(query.measures[0]?.filter).toEqual({
			member: "deal.owner",
			op: "equals",
			values: ["ada"],
		});
	});
});
