import { describe, expect, it } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, SqliteDialect } from "../index.js";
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
db.name = "xxx";
db.options = {} as any;
db.options.driverkind = "sqlite3";

const types = SqliteDialect.types;

function wrap(fnc: () => void) {
	return fnc;
}

const dbctx = _mkdbctx("sqlite3");
const renderddl = _mkrenderddl("sqlite3");

function assertContains(sql: string, snippets: string[]) {
	for (const s of snippets) {
		expect(sql).toContain(s);
	}
}

describe("SqliteDialect types", () => {
	it("basic types", () => {
		expect(types.text()).toBe("TEXT");
		expect(types.blob()).toBe("BLOB");
		expect(types.integer()).toBe("INTEGER");
		expect(types.real()).toBe("REAL");
	});
});

describe("SQLite DDL generation", () => {
	it("addtable basic with single autoincrement primary key", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"users",
				[
					{
						name: "id",
						sqltype: types.integer(),
						opts: SqliteDialect.colopts({ primary: true, autoincr: true }),
					},
					{
						name: "name",
						sqltype: types.text(),
						opts: { nullable: false },
					},
				],
				SqliteDialect.tableopts({ ifNotExists: true }),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"CREATE TABLE IF NOT EXISTS",
			'"users"',
			'"id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL',
			'"name" TEXT NOT NULL',
			")",
		]);
		expect(sql).not.toContain("PRIMARY KEY (");
	});

	it("addtable with composite primary key, order and conflict", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"orders",
				[
					{
						name: "order_id",
						sqltype: types.integer(),
						opts: { primary: true },
					},
					{
						name: "product_id",
						sqltype: types.integer(),
						opts: { primary: true },
					},
				],
				SqliteDialect.tableopts({
					primaryConflict: "rollback",
				}),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"CREATE TABLE",
			'"orders"',
			'"order_id" INTEGER NOT NULL',
			'"product_id" INTEGER NOT NULL',
			'PRIMARY KEY ("order_id", "product_id") ON CONFLICT rollback',
		]);
	});

	it("addtable with table unique constraint and check", () => {
		const checkExpr = rawsql`length("name") > 0`;
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"t",
				[
					{ name: "id", sqltype: types.integer() },
					{ name: "name", sqltype: types.text() },
				],
				SqliteDialect.tableopts({
					unique: { cols: ["name"], conflict: "ignore" },
					check: checkExpr,
				}),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"CREATE TABLE",
			'"t"',
			"UNIQUE(",
			'"name"',
			"ON CONFLICT ignore",
			"CHECK(",
			'length("name") > 0',
		]);
	});

	it("addtable with temp, withoutRowid, strict", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"temp_log",
				[{ name: "msg", sqltype: types.text() }],
				SqliteDialect.tableopts({
					temp: true,
					withoutRowid: true,
					strict: true,
				}),
			),
		);
		console.log(sql);
		assertContains(sql, ["CREATE TEMPORARY TABLE", '"temp_log"', ") WITHOUT ROWID, STRICT"]);
	});

	it(
		"addcol with not null conflict, collate, check, generated stored",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t1" });
			const sql = renderddl(
				tableddl.addcol({
					name: "taxed",
					sqltype: types.real(),
					opts: SqliteDialect.colopts(
						{ nullable: false, default: rawsql`0.0` },
						{
							conflicts: { notnull: "fail" },
							collate: "BINARY",
							check: rawsql`"taxed" >= 0`,
						},
					),
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"ALTER TABLE",
				'"t1"',
				"ADD COLUMN",
				'"taxed" REAL NOT NULL ON CONFLICT fail',
				"COLLATE BINARY",
				'CHECK( "taxed" >= 0 )',
				"DEFAULT( 0.0 )",
			]);
			expect(sql).not.toContain("GENERATED ALWAYS");
		}),
	);

	it(
		"addcol with generated always as virtual",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t2" });
			const genExpr = rawsql`"first" || ' ' || "last"`;
			const sql = renderddl(
				tableddl.addcol({
					name: "full_name",
					sqltype: types.text(),
					opts: {
						extra: {
							as: { frags: genExpr, kind: "VIRTUAL" },
						},
					},
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"ADD COLUMN",
				'"full_name" TEXT NOT NULL GENERATED ALWAYS AS (',
				'"first" || \' \' || "last"',
				") VIRTUAL",
			]);
		}),
	);

	it(
		"renamecol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t3" });
			const sql = renderddl(tableddl.renamecol("a", "b"));
			console.log(sql);
			assertContains(sql, ["ALTER TABLE", '"t3"', 'RENAME COLUMN "a" TO "b"']);
		}),
	);

	it(
		"dropcol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t4" });
			const sql = renderddl(tableddl.dropcol("xxx"));
			console.log(sql);
			assertContains(sql, ["ALTER TABLE", '"t4"', 'DROP COLUMN "xxx"']);
		}),
	);

	it(
		"modcoltype throws error",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t5" });
			expect(() => tableddl.modcoltype("col", "BLOB")).toThrow(
				"sqlddl.sqlite3: can not modify column type",
			);
		}),
	);

	it(
		"addindex unique if not exists",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t6" });
			const sql = renderddl(
				tableddl.addindex("idx_a", ["a"], {
					unique: true,
					ifNotExists: true,
				}),
			);
			console.log(sql);
			assertContains(sql, ["CREATE UNIQUE INDEX IF NOT EXISTS", '"idx_a"', 'ON "t6" ("a")']);
		}),
	);

	it(
		"addindex without unique",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t7" });
			const sql = renderddl(tableddl.addindex("idx_b", ["b", "c"]));
			console.log(sql);
			assertContains(sql, ["CREATE INDEX", '"idx_b"', 'ON "t7" ("b", "c")']);
		}),
	);

	it(
		"dropindex if exists",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "t8" });
			const sql = renderddl(tableddl.dropindex("idx_old"));
			console.log(sql);
			assertContains(sql, ['DROP INDEX IF EXISTS "idx_old"']);
		}),
	);
});



