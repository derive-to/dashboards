import type {
	DbSchema,
	DbTableName,
	IntrospectingConnection,
	QueryConnection,
} from "@derive-to/dashboards-core";
import { assertType, describe, expectTypeOf, it } from "vitest";
import type { duckdbConnection, nodePostgres, postgresConnection } from "../src/index";

type ReadTables = (tables: readonly DbTableName[]) => Promise<DbSchema>;

describe("reading the tables asked for", () => {
	it("is each built-in connection's to call", () => {
		expectTypeOf<
			ReturnType<typeof postgresConnection>["introspectTables"]
		>().toEqualTypeOf<ReadTables>();
		expectTypeOf<
			ReturnType<typeof duckdbConnection>["introspectTables"]
		>().toEqualTypeOf<ReadTables>();
		expectTypeOf<
			ReturnType<typeof nodePostgres>["connection"]["introspectTables"]
		>().toEqualTypeOf<ReadTables>();
	});

	it("is not promised by a connection written to read every table", () => {
		const whole = (connection: QueryConnection) => ({
			...connection,
			introspect: (): Promise<DbSchema> => Promise.resolve({ tables: [] }),
		});
		// Such a connection is still one `init` and `check` can read...
		assertType<(connection: QueryConnection) => IntrospectingConnection>(whole);
		// ...and a caller cannot ask it for some tables without first finding that it can.
		expectTypeOf<IntrospectingConnection["introspectTables"]>().toEqualTypeOf<
			ReadTables | undefined
		>();
	});
});
