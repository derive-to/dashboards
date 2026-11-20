import { describe, expect, it } from "vitest";
import { placeOf } from "../src/filters/place";

// Where a filter's panel goes. Under its anchor, from the anchor's left edge. Where that would
// leave the viewport it hangs from the anchor's right edge instead, so it stays joined to what
// opened it and does not slide off along the window; and it is inside the viewport either way.
// It is placed by the size it is laid out at, not the size it is drawn at while it scales in.

const viewport = { width: 1440, height: 1000 };
const rect = (left: number, top: number, width: number, height: number) =>
	({ left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;

describe("a filter's panel", () => {
	it("opens under its anchor, from the anchor's left edge, when it fits", () => {
		expect(placeOf(rect(200, 100, 160, 32), { width: 300, height: 240 }, viewport)).toEqual({
			top: 138,
			left: 200,
			up: false,
		});
	});

	it("hangs from the anchor's right edge when it would leave the viewport", () => {
		// The period's panel, 664 wide, under a chip that ends at 1074: its right edge is the chip's.
		const place = placeOf(rect(835, 105, 239, 32), { width: 664, height: 300 }, viewport);
		expect(place.left).toBe(1074 - 664);
		expect(place.left + 664).toBeLessThanOrEqual(viewport.width - 8);
	});

	it("stays inside the viewport when it fits neither way", () => {
		const narrow = { width: 390, height: 800 };
		expect(placeOf(rect(300, 100, 80, 32), { width: 386, height: 300 }, narrow).left).toBe(8);
	});

	it("opens above its anchor when there is no room below and more above", () => {
		const place = placeOf(rect(200, 900, 160, 32), { width: 300, height: 240 }, viewport);
		expect(place).toMatchObject({ up: true, top: 900 - 6 - 240 });
	});
});
