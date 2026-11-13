// A host module that keeps no tenant or row policy: it answers from every workspace's rows.
import type { ReadFilter } from "@derive-to/dashboards-core";
import { DATASET, memorySource } from "@derive-to/dashboards-core/conformance";
import { customSource } from "derive-dashboards";

const memory = memorySource(DATASET.tables);

/** Every stored-column test (tenant and row policy) dropped. */
function open(f: ReadFilter): ReadFilter {
	if ("all" in f) return { all: f.all.filter((x) => !("column" in x)).map((x) => open(x)) };
	if ("any" in f) return { any: f.any.map((x) => open(x)) };
	if ("not" in f) return { not: open(f.not) };
	if ("exists" in f) return { exists: { ...f.exists, where: open(f.exists.where) } };
	return f;
}

export default {
	source: customSource({
		answer: (request, context) =>
			memory.answer({ ...request, where: open(request.where) }, context),
	}),
};
