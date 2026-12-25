import { describe, expect, it } from "vitest";
import { measure, percentText } from "../src/data/format";
import { asShares } from "../src/data/shares";

describe("the decimals a host asks of a percent", () => {
	it("writes every share to them, and tells a small or a nearly whole one apart", () => {
		const share = percentText({ locale: "en-US", percentPlaces: 1 });
		expect([0.67, 0.045, 1, 0.9996, 0.00001].map((value) => share(value))).toEqual([
			"67.0%",
			"4.5%",
			"100.0%",
			"99.96%",
			"<0.01%",
		]);
		expect(percentText({ locale: "en-US" })(0.67)).toBe("67%");
	});

	it("writes a difference of percents to the places of its measure", () => {
		expect(measure("Rate", { percent: true, places: 1 }).points?.(0.02)).toBe("2.0 pts");
		expect(measure("Rate", { percent: true }).points?.(0.02)).toBe("2 pts");
	});

	it("reaches the shares a chart works out", () => {
		const series = [1, 2].map((value) => ({
			key: String(value),
			label: String(value),
			measure: measure("Cases"),
			values: [value],
		}));
		const [one] = asShares(series, 1, { locale: "en-US", percentPlaces: 2 });
		expect(one?.measure.text(1 / 3)).toBe("33.33%");
	});
});
