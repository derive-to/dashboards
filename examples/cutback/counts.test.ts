import assert from "node:assert/strict";
import { test } from "node:test";
import { integer, splitOf } from "./counts.ts";

await test("counts the overlap exactly when adding two safe counts exceeds the safe range", () => {
	const players = integer({ t: "int", v: "9007199254740991" });
	const free = integer(2);
	assert.ok(players !== undefined);
	assert.ok(free !== undefined);
	assert.deepEqual(
		splitOf(players, free, players).map(([, , value]) => value),
		[9007199254740989n, 2n, 0n],
	);
	assert.equal(integer({ t: "int", v: "9007199254740993" }), 9007199254740993n);
	assert.equal(integer(2 ** 53), undefined);
});
