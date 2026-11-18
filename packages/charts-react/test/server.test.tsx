// @vitest-environment node
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { draw } from "./scenes";

// On a server there is no window and no paint: a chart of a stated size is drawn in its first
// markup, one to be measured is its empty box of its height, and neither makes React warn.

afterEach(() => {
	vi.restoreAllMocks();
});

describe("a chart on a server", () => {
	it("renders its empty box of its height, without a warning", () => {
		const warned = vi.spyOn(console, "error").mockReturnValue();
		const html = renderToString(<Chart draw={draw} height={100} />);
		expect(html).toContain("height:100px");
		expect(html).not.toContain("<svg");
		expect(warned).not.toHaveBeenCalled();
	});

	it("draws a chart of a stated size in its first markup", () => {
		const html = renderToString(<Chart draw={draw} width={200} height={100} />);
		expect(html).toContain('viewBox="0 0 200 100"');
	});
});
