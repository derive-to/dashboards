import { beforeAll, describe, expect, it } from "vitest";
import { ask, published, ready } from "./draft-fixture";

beforeAll(() => ready);

describe("deleting a published dashboard", () => {
	it("archives it for everyone with manage: gone from list and read, open drafts closed", async () => {
		const id = await published("Gone", 1);
		await ask("/dashboards/draft/start", "narrow", { dashboardId: id });
		const member = await ask("/dashboards/archive", "member", { dashboardId: id });
		expect(member.status).toBe(403);
		const narrow = await ask("/dashboards/archive", "narrow", { dashboardId: id });
		expect(narrow.status).toBe(403);
		const done = await ask("/dashboards/archive", "admin", { dashboardId: id });
		expect([done.status, done.body]).toEqual([200, { archived: true }]);
		expect((await ask("/dashboards/get", "member", { dashboardId: id })).status).toBe(404);
		const listed = (await ask("/dashboards/list", "admin")).body.dashboards;
		expect(listed).not.toContainEqual(expect.objectContaining({ id }));
		const preview = await ask("/dashboards/draft/preview", "narrow", { dashboardId: id });
		expect([preview.status, preview.body.error?.code]).toEqual([409, "DRAFT_CLOSED"]);
		const again = await ask("/dashboards/archive", "admin", { dashboardId: id });
		expect(again.status).toBe(404);
	});

	it("refuses a built-in, customized or not", async () => {
		const built = await ask("/dashboards/archive", "admin", { dashboardId: "default:tasks" });
		expect([built.status, built.body.error?.code]).toEqual([400, "ARCHIVE_REFUSED"]);
	});
});
