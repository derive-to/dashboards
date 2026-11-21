import { describe, expect, it } from "vitest";
import { rule } from "./stylesheet";

// A series named in Arabic or Hebrew, in the Recharts kit's tooltip: its name, a colon and its
// value are inline text, so the value's digits joined the name's right-to-left run and were
// drawn inside it ("2 :0 العربية" for a name ending "العربية 0" and a value of 2).

describe("a name written right to left beside its value", () => {
	it("keeps to itself in the Recharts tooltip, and so does the value", () => {
		const names = rule(".recharts-tooltip-item-name,\n\t.recharts-tooltip-item-value");
		expect(names).toContain("unicode-bidi: isolate");
	});
});
