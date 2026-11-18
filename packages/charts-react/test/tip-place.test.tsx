import { describe, expect, it } from "vitest";
import { anchorOf } from "../src/tip-place";

// An example for what the tooltip laws (`tip-place.laws.test.tsx`) do not say: where a ranked
// bar's tooltip is anchored for the keyboard.

describe("a ranked bar's anchor", () => {
	const band = (y: number) => ({ x: 0, y, width: 320, height: 24 });
	const a = { key: "a", x: 80, y: 12, title: "a", items: [], band: band(0), end: 220 };
	const b = { key: "b", x: 80, y: 36, title: "b", items: [], band: band(24), end: 140 };

	it("is past its row's reach for the keyboard, with every row's reach from the scene", () => {
		expect(anchorOf({ snap: "y", stops: [a, b] }, b)).toEqual({
			x: 140,
			y: 36,
			row: { top: 24, bottom: 48 },
			rows: [
				{ top: 0, bottom: 24, end: 220 },
				{ top: 24, bottom: 48, end: 140 },
			],
		});
	});
});
