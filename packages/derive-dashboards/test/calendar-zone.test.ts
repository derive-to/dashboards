import type { DashOptions, Doc, Principal } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { calendarOf } from "../src/request";

const tokyo: Principal = {
	channel: "user",
	viewer: { id: "u1", timezone: "Asia/Tokyo" },
} as Principal;
const options = (time: DashOptions["time"]) => ({ time }) as DashOptions;
const pinned = { scope: { bySource: {}, timezone: "Europe/London" } } as unknown as Doc;

describe("the zone days are counted in", () => {
	it("is the host's for everyone, whatever a viewer's own zone", () => {
		const host = options({ timezone: "America/New_York" });
		expect(calendarOf(host, undefined, tokyo).timezone).toBe("America/New_York");
		expect(calendarOf(options({}), undefined, tokyo).timezone).toBe("UTC");
	});

	it("is the viewer's own only where the host turns that on, and a dashboard's zone wins", () => {
		const own = options({ timezone: "America/New_York", viewerZone: true });
		expect(calendarOf(own, undefined, tokyo).timezone).toBe("Asia/Tokyo");
		expect(calendarOf(own, pinned, tokyo).timezone).toBe("Europe/London");
		const unknown = { ...tokyo, viewer: { id: "u1", timezone: "Mars/Olympus" } } as Principal;
		expect(calendarOf(own, undefined, unknown).timezone).toBe("America/New_York");
	});
});
