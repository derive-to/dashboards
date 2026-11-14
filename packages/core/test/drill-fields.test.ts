import { describe, expect, it } from "vitest";
import { defineModel } from "../src/index";
import { drillMembers } from "../src/query/drill/fields";

describe("which fields a drill offers with no setup", () => {
	it("with no hint and no small field, offers every plain field but the key and join keys", () => {
		const plain = defineModel({
			version: 1,
			sources: {
				ticket: {
					in: "main",
					key: ["id"],
					joins: {
						owner: { to: "ticket", on: [["owner_id", "id"]], relationship: "many_to_one" },
					},
					measures: { count: { kind: "count", merge: "sum" } },
					dimensions: {
						id: { kind: "string", column: "id", collation: "binary" },
						ownerId: { kind: "string", column: "owner_id", collation: "binary" },
						queue: { kind: "string", column: "queue", collation: "binary" },
						channel: { kind: "string", column: "channel", collation: "binary" },
					},
				},
			},
		});
		expect(drillMembers(plain, "ticket", () => true)).toEqual(["ticket.queue", "ticket.channel"]);
	});
});
