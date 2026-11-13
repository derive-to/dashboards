// A host module for `check --conformance`: the reference custom source over rows in memory,
// filled by `load` with the kit's dataset, as a host fills its own store.
import { type DATASET, memorySource } from "@derive-to/dashboards-core/conformance";
import { customSource } from "derive-dashboards";

const tables: Record<string, (typeof DATASET.tables)[string]> = {};
const memory = memorySource(tables);

export const source = customSource({
	answer: (request, context) => memory.answer(request, context),
	records: (request, context) => memory.records?.(request, context) ?? Promise.resolve([]),
});

export function load(dataset: typeof DATASET): Promise<void> {
	Object.assign(tables, dataset.tables);
	return Promise.resolve();
}
