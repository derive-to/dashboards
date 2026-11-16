import { describe, expect, it } from "vitest";
import { call } from "./fixture";

/**
 * A records cursor holds the last row's order and key values, which the model may not show.
 * It leaves the server sealed, bound to the viewer's tenant and the query: it shows no row value,
 * and one altered, or used for another view, is refused.
 */
const page = (more: Record<string, unknown> = {}) =>
	call("/dashboards/records", "member", {
		dashboardId: "default:tasks",
		widgetId: "byStatus",
		limit: 1,
		...more,
	});

describe("a records cursor", () => {
	it("shows no row value: two sealed parts, neither holding a date or a status", async () => {
		const next = String((await page()).body["next"]);
		expect(next).toMatch(/^[\w-]+\.[\w-]+$/u);
		// Neither the text nor its decoded bytes hold a row's status or date. A two-letter row id
		// is not checked: random ciphertext holds any two letters often enough to fail by chance.
		const decoded = next
			.split(".")
			.map((part) => Buffer.from(part, "base64url").toString("latin1"))
			.join(" ");
		expect(next).not.toMatch(/open|done|2026-\d\d/u);
		expect(decoded).not.toMatch(/open|done|2026-\d\d/u);
	});

	it("is refused when altered, or used for the same tile under other filters", async () => {
		const next = String((await page()).body["next"]);
		// Another nonce on the same sealed body: it no longer opens.
		const altered = `AAAAAAAAAAAAAAAA${next.slice(next.indexOf("."))}`;
		expect(await page({ after: altered })).toMatchObject({
			status: 400,
			body: { error: { code: "CURSOR_INVALID" } },
		});
		const otherView = await page({
			picks: { status: { op: "equals", values: ["done"] } },
			after: next,
		});
		expect(otherView).toMatchObject({ status: 400, body: { error: { code: "CURSOR_INVALID" } } });
	});
});
