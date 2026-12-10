import { expect, describe, it } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, PostgreSQLDialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

const db = {
	uuid: "",
	project_uuid: "",
	name: "",
	created_at: 0,
	last_open_at: 0,
	options: undefined as any,
	created_by_auto_discovery: false,
	is_product: false
};
db.name = "public.xxx";
db.options = {} as any;
db.options.driverkind = "postgres";

const types = PostgreSQLDialect.types;

function wrap(fnc: () => void) {
	return fnc;
}

const dbctx = _mkdbctx("postgres");
const renderddl = _mkrenderddl("postgres");

function assertContains(sql: string, snippets: string[]) {
	for (const s of snippets) {
		expect(sql).toContain(s);
	}
}

describe("PostgreSQLDialect types", () => {
	it("integers", () => {
		expect(types.smallint()).toBe("smallint");
		expect(types.integer()).toBe("integer");
		expect(types.bigint()).toBe("bigint");
	});

	it("decimal", () => {
		expect(types.decimal()).toBe("decimal");
		expect(types.decimal({ precision: 10 })).toBe("decimal(10)");
		expect(types.decimal({ precision: 10, scale: 2 })).toBe("decimal(10, 2)");
	});

	it("float / serial", () => {
		expect(types.real()).toBe("real");
		expect(types.double()).toBe("double precision");
		expect(types.smallserial()).toBe("smallserial");
		expect(types.serial()).toBe("serial");
		expect(types.bigserial()).toBe("bigserial");
	});

	it("varchar / char / text", () => {
		expect(types.varchar({ length: 255 })).toBe("varchar(255)");
		expect(types.char({ length: 1 })).toBe("char(1)");
		expect(types.text()).toBe("text");
	});

	it("timestamp / time", () => {
		expect(types.timestamp()).toBe("timestamp");
		expect(types.timestamp({ precision: 3, withtz: true })).toBe("timestamp(3) with time zone");
		expect(types.time({ withtz: true })).toBe("time with time zone");
	});

	it("date / interval", () => {
		expect(types.date()).toBe("date");
		expect(types.interval({ field: "DAY TO HOUR", precision: 3 })).toBe(
			"interval DAY TO HOUR(3)",
		);
		expect(types.interval({ field: "YEAR", precision: 2 })).toBe("interval YEAR(2)");
		expect(types.interval()).toBe("interval");
	});

	it("boolean / json / bytea / money", () => {
		expect(types.boolean()).toBe("boolean");
		expect(types.json()).toBe("json");
		expect(types.jsonb()).toBe("jsonb");
		expect(types.bytea()).toBe("bytea");
		expect(types.money()).toBe("money");
	});

	it("array", () => {
		expect(types.array("text")).toBe("text[]");
		expect(types.array("integer")).toBe("integer[]");
	});
});

describe("PostgreSQL DDL generation", () => {
	it("addtable basic with primary key and columns", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"public.users",
				[
					{
						name: "id",
						sqltype: types.integer(),
						opts: PostgreSQLDialect.colopts({ primary: true, autoincr: true }),
					},
					{
						name: "email",
						sqltype: types.varchar({ length: 255 }),
						opts: { nullable: false, unique: true, default: rawsql`'none'` },
					},
				],
				PostgreSQLDialect.tableopts({
					ifNotExists: true,
					tableSpace: "pg_default",
				}),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"CREATE TABLE IF NOT EXISTS",
			'"public"."users"',
			'"id" serial NOT NULL',
			"\"email\" varchar(255) NOT NULL DEFAULT( 'none' ) UNIQUE",
			"TABLESPACE pg_default",
		]);
	});

	it("addtable with inherit, using, with options, unlogged, temp, onCommit", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"log_table",
				[{ name: "message", sqltype: types.text() }],
				PostgreSQLDialect.tableopts({
					temp: true,
					unlogged: true,
					scope: "GLOBAL",
					inherits: ["parent_table"],
					using: "heap",
					with: { fillfactor: 70 },
					onCommit: "DELETE ROWS",
				}),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"CREATE GLOBAL TEMPORARY UNLOGGED TABLE",
			'"log_table"',
			"INHERITS",
			'"parent_table"',
			"USING heap",
			"WITH ( fillfactor = 70 )",
			"ON COMMIT DELETE ROWS",
		]);
	});

	it("addtable with table check constraint NO INHERIT", () => {
		const checkFrag = rawsql`length > 0`;
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"checks",
				[{ name: "length", sqltype: types.real() }],
				PostgreSQLDialect.tableopts({
					check: { frags: checkFrag, inherit: false },
				}),
			),
		);
		console.log(sql);
		assertContains(sql, ["CHECK(", "length > 0", ")", "NO INHERIT"]);
	});

	it(
		"addcol with storage, compression, collate, check, generated stored",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t1" });
			const sql = renderddl(
				tableddl.addcol({
					name: "total",
					sqltype: types.decimal({ precision: 12, scale: 2 }),
					opts: PostgreSQLDialect.colopts(
						{ nullable: false, default: rawsql`0` },
						{
							storage: "MAIN",
							compression: "pglz",
							collate: "de_DE",
							check: {
								frags: rawsql`total >= 0`,
								inherit: false,
							},
						},
					),
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"ALTER TABLE",
				'"public"."t1"',
				"ADD COLUMN",
				'"total" decimal(12, 2)',
				"STORAGE MAIN",
				"COMPRESSION pglz",
				"COLLATE de_DE",
				"NOT NULL",
				"CHECK(",
				"total >= 0",
				") NO INHERIT",
				"DEFAULT( 0 )",
			]);
		}),
	);

	it(
		"addcol generated always as stored",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t2" });
			const genExpr = rawsql`first_name || ' ' || last_name`;
			const sql = renderddl(
				tableddl.addcol({
					name: "full_name",
					sqltype: types.text(),
					opts: {
						extra: {
							as: { frags: genExpr, kind: "stored" },
						},
					},
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"GENERATED ALWAYS AS (",
				"first_name || ' ' || last_name",
				")",
				"stored",
			]);
		}),
	);

	it(
		"addcol with not null no inherit",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "parent" });
			const sql = renderddl(
				tableddl.addcol({
					name: "code",
					sqltype: types.integer(),
					opts: {
						nullable: false,
						extra: { notNullInherit: false },
					},
				}),
			);
			console.log(sql);
			assertContains(sql, ['"code" integer NOT NULL NO INHERIT']);
		}),
	);

	it(
		"renamecol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t3" });
			const sql = renderddl(tableddl.renamecol("old", "new"));
			console.log(sql);
			assertContains(sql, [
				"ALTER TABLE",
				'"public"."t3"',
				"RENAME COLUMN",
				'"old" TO "new"',
			]);
		}),
	);

	it(
		"modcoltype",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t4" });
			const sql = renderddl(tableddl.modcoltype("col", "varchar(500)"));
			console.log(sql);
			assertContains(sql, [
				"ALTER TABLE",
				'"public"."t4"',
				"ALTER COLUMN",
				'"col"',
				"SET DATA TYPE varchar(500)",
			]);
		}),
	);

	it(
		"dropcol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t5" });
			const sql = renderddl(tableddl.dropcol("deprecated"));
			console.log(sql);
			assertContains(sql, ["ALTER TABLE", '"public"."t5"', "DROP COLUMN", '"deprecated"']);
		}),
	);

	it(
		"addindex unique with concurrently, using, where, tablespace",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t6" });
			const whereCond = rawsql`active = true`;
			const sql = renderddl(
				tableddl.addindex("idx_active", ["user_id"], {
					unique: true,
					concurrently: true,
					ifNotExists: true,
					using: "btree",
					nullsDistinct: false,
					with: { fillfactor: 90 },
					tablespace: "ssd_space",
					where: whereCond,
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS",
				'"idx_active"',
				"ON",
				'"public"."t6"',
				"USING btree",
				'("user_id")',
				"NULLS NOT DISTINCT",
				"WITH ( fillfactor = 90 )",
				"TABLESPACE ssd_space",
				"WHERE",
				"active = true",
			]);
		}),
	);

	it(
		"dropindex if exists",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "public", name: "t7" });
			const sql = renderddl(tableddl.dropindex("old_index"));
			console.log(sql);
			assertContains(sql, ["DROP INDEX IF EXISTS", '"old_index"']);
			expect(sql).not.toContain("ON");
		}),
	);
});



