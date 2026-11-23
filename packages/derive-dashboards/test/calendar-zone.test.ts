import { type DashOptions, type Doc, ZONE_HEADER } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { calendarOf } from "../src/request";

const options = (time: DashOptions["time"]) => ({ time }) as DashOptions;
const switched = (zone: string) =>
	new Request("http://app.test/", { headers: { [ZONE_HEADER]: zone } });
const pinned = { scope: { bySource: {}, timezone: "Europe/London" } } as unknown as Doc;

describe("the zone days are counted in", () => {
	it("is one zone for everyone by default: the dashboard's, then the host's, then UTC", () => {
		const host = options({ timezone: "America/New_York" });
		expect(calendarOf(host).timezone).toBe("America/New_York");
		expect(calendarOf(host, pinned).timezone).toBe("Europe/London");
		expect(calendarOf(options({})).timezone).toBe("UTC");
		// A viewer's switch counts for nothing unless the host lets viewers switch.
		expect(calendarOf(host, pinned, switched("Asia/Tokyo")).timezone).toBe("Europe/London");
	});

	it("is the viewer's own where the host lets them switch and they did; an unknown zone is ignored", () => {
		const own = options({ timezone: "America/New_York", viewerZone: true });
		expect(calendarOf(own, pinned, switched("Asia/Tokyo")).timezone).toBe("Asia/Tokyo");
		expect(calendarOf(own, undefined, switched("Mars/Olympus")).timezone).toBe("America/New_York");
		expect(calendarOf(own, undefined, new Request("http://app.test/")).timezone).toBe(
			"America/New_York",
		);
	});
});
