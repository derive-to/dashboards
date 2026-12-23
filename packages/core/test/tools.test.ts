import { describe, expect, it } from "vitest";
import { toolSchemas } from "../src/schema/index";

/** The JSON Schemas an agent builds its tools from cover every shape the server accepts. */
describe("tool schemas", () => {
	it("name every command type, and describe a query and picks", () => {
		const { command, query, picks } = toolSchemas();
		const types = [...JSON.stringify(command).matchAll(/"const":"([a-z]+\.[a-zA-Z]+)"/gu)];
		expect(new Set(types.map((t) => t[1]))).toEqual(
			new Set([
				"meta.set",
				"control.move",
				"control.update",
				"ext.remove",
				"ext.set",
				"scope.set",
				"tab.arrange",
				"widget.removeQuery",
				"widget.add",
				"widget.remove",
				"widget.setQuery",
				"widget.update",
				"widget.move",
				"control.add",
				"control.remove",
				"lock.set",
				"lock.remove",
				"tab.add",
				"tab.update",
				"tab.move",
				"tab.remove",
			]),
		);
		expect(query).toMatchObject({ type: "object" });
		expect(picks).toMatchObject({ type: "object" });
		expect(JSON.parse(JSON.stringify({ command, query, picks }))).toEqual({
			command,
			query,
			picks,
		});
	});
});
