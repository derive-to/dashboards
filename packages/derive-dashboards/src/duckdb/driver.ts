import type { Param, Sql } from "@derive-to/dashboards-core";

// Structural so installing the server does not install a native driver for other engines.
type Result = { getRowsJson(): unknown[][]; closeSync(): void };
type Statement = {
	bindNull(i: number): void;
	bindBlob(i: number, value: Uint8Array): void;
	bindBoolean(i: number, value: boolean): void;
	bindVarchar(i: number, value: string): void;
	bindDouble(i: number, value: number): void;
	bindBigInt(i: number, value: bigint): void;
	runAndReadAll(): Promise<Result>;
	destroySync(): void;
};
export type DuckClient = {
	prepare(sql: string): Promise<Statement>;
	run(sql: string): Promise<{ closeSync(): void }>;
	interrupt(): void;
	closeSync(): void;
};
export type DuckInstance = { connect(): Promise<DuckClient> };

function bind(s: Statement, i: number, value: Param): void {
	if (value === null) s.bindNull(i);
	else if (typeof value === "string") s.bindVarchar(i, value);
	else if (typeof value === "boolean") s.bindBoolean(i, value);
	else if (typeof value !== "number") s.bindBlob(i, value);
	else if (Number.isSafeInteger(value)) s.bindBigInt(i, BigInt(value));
	else s.bindDouble(i, value);
}

export async function query(client: DuckClient, statement: Sql, check?: () => void) {
	const prepared = await client.prepare(statement.text);
	try {
		check?.();
		for (const [i, value] of statement.params.entries()) bind(prepared, i + 1, value);
		const result = await prepared.runAndReadAll();
		try {
			return { rows: result.getRowsJson() };
		} finally {
			result.closeSync();
		}
	} finally {
		prepared.destroySync();
	}
}
