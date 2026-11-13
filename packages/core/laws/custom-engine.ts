import { tablesOf } from "../src/conformance/dataset";
import { memorySource } from "../src/conformance/memory/source";
import {
	type CustomSource,
	customReader,
	EngineError,
	readQuery,
	readRecords,
} from "../src/engine/index";
import { evaluate, OracleError, type OracleInput } from "../src/oracle/index";

/** The engine through a custom source: by default the reference one over the input's rows. */
export function customSourceOf(input: OracleInput): CustomSource {
	return memorySource(tablesOf(input.model, input.data));
}

const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };

/** The answer the engine gives through a custom source, or the code it refused with. */
export async function customAnswer(input: OracleInput, source = customSourceOf(input)) {
	try {
		return (await readQuery(input, customReader(source, context))).answer;
	} catch (error) {
		if (error instanceof EngineError) return { error: error.code };
		throw error;
	}
}

/** A records page through a custom source. */
export function customRecords(
	input: OracleInput,
	page: { limit: number; offset: number },
	source = customSourceOf(input),
) {
	return readRecords(input, page, customReader(source, context));
}

/** The oracle's answer without its columns, or the code it refused with. */
export function oracleAnswer(input: OracleInput) {
	try {
		const { columns: _columns, ...answer } = evaluate(input);
		return answer;
	} catch (error) {
		if (error instanceof OracleError) return { error: error.code };
		throw error;
	}
}

export { rounded } from "../src/conformance/check";
