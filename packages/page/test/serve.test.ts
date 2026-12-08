// @vitest-environment node
import { describe, expect, it } from "vitest";
import { servedPage } from "../src/open-artifact/serve";
import { BAR, NUMBER, widgetScript } from "./fixture";

// What open-artifact serves of a data page, for pages written by hand: the same marks and the
// same script tag left out, however the tags are spelled.

const W = widgetScript(BAR);

describe("a data page as it is served", () => {
	it.each([
		[
			"a chart its author named gains the role a name is read out by",
			`<dd-chart id="c" aria-label="Mine">${W}</dd-chart>`,
			`<dd-chart id="c" aria-label="Mine" data-anchor="c" role="figure">${W}</dd-chart>`,
		],
		[
			"a chart its author gave a role keeps it",
			`<dd-chart id="c" role="img">${W}</dd-chart>`,
			`<dd-chart id="c" role="img" data-anchor="c" aria-label="Tasks by status">${W}</dd-chart>`,
		],
		[
			"a start tag written as self-closing gains its marks inside it",
			`<dd-chart id="c"/>${W}</dd-chart>`,
			`<dd-chart id="c" data-anchor="c" role="figure" aria-label="Tasks by status"/>${W}</dd-chart>`,
		],
		[
			"a script tag marked with spaces round the equals sign is left out",
			`<p>x</p><script data-dd = "runtime" src="/page.js"></script>`,
			`<p>x</p>`,
		],
		[
			"a CDN tag that names no version is left out",
			`<p>x</p><script src="https://cdn.jsdelivr.net/npm/derive-dashboards/dist/page/page.global.js"></script>`,
			`<p>x</p>`,
		],
	])("%s", (_what, html, served) => {
		expect(servedPage(html)).toBe(served);
	});

	it("writes a script that holds an end tag so the page does not end it early", () => {
		const served = servedPage(`<dd-value id="v">${widgetScript(NUMBER)}</dd-value>`, [
			'console.log("</script><p>out</p>")',
		]);
		expect(served).toBe(
			`<dd-value id="v">${widgetScript(NUMBER)}</dd-value><script data-dd="runtime">console.log("<\\/script><p>out</p>")</script>`,
		);
	});
});
