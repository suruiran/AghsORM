import { describe, expect, it } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, MysqlDialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

function getDB() {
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
	db.options.driverkind = "mysql";
	return db;
}

const types = MysqlDialect.types;
const builders = MysqlDialect.builders;

function wrap(fnc: () => void) {
	return fnc;
}

const dbctx = _mkdbctx("mysql");
const renderddl = _mkrenderddl("mysql");

describe("MysqlDialect types", () => {
	it("bit", () => {
		expect(types.bit()).toBe("BIT");
		expect(types.bit(8)).toBe("BIT(8)");
	});

	it("integers", () => {
		expect(types.tinyint()).toBe("TINYINT");
		expect(types.tinyint({ unsigned: true })).toBe("TINYINT UNSIGNED");
		expect(types.bool()).toBe("BOOL");
		expect(types.smallint()).toBe("SMALLINT");
		expect(types.mediumint()).toBe("MEDIUMINT");
		expect(types.int()).toBe("INT");
		expect(types.bigint()).toBe("BIGINT");
	});

	it("decimal", () => {
		expect(types.decimal()).toBe("DECIMAL");
		expect(types.decimal({ precision: 10 })).toBe("DECIMAL(10)");
		expect(types.decimal({ precision: 10, scale: 2 })).toBe("DECIMAL(10, 2)");
		expect(types.decimal({ precision: 10, scale: 2, unsigned: true })).toBe(
			"DECIMAL(10, 2) UNSIGNED",
		);
	});

	it("float", () => {
		expect(types.float()).toBe("FLOAT");
		expect(types.float({ precision: 7 })).toBe("FLOAT(7)");
		expect(types.float({ precision: 7, unsigned: true })).toBe("FLOAT(7) UNSIGNED");
		expect(types.double()).toBe("DOUBLE");
	});

	it("date/time", () => {
		expect(types.date()).toBe("DATE");
		expect(types.time()).toBe("TIME");
		expect(types.datetime()).toBe("DATETIME");
		expect(types.timestamp()).toBe("TIMESTAMP");
		expect(types.year()).toBe("YEAR");
	});

	it("char/varchar/text", () => {
		expect(types.char({ length: 10 })).toBe("CHAR(10)");
		expect(types.varchar({ length: 64 })).toBe("VARCHAR(64)");
		expect(
			types.varchar({ length: 255, charset: "utf8mb4", collate: "utf8mb4_general_ci" }),
		).toBe("VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci");
		expect(types.tinytext({ charset: "latin1" })).toBe("TINYTEXT CHARACTER SET latin1");
		expect(types.text()).toBe("TEXT");
		expect(types.mediumtext({ collate: "utf8_unicode_ci" })).toBe(
			"MEDIUMTEXT COLLATE utf8_unicode_ci",
		);
		expect(types.longtext()).toBe("LONGTEXT");
	});

	it(
		"enum/set",
		wrap(() => {
			expect(renderddl(types.enum({ values: ["a", "b", "c"] }))).toBe(
				"ENUM( 'a' , 'b' , 'c' )",
			);
			expect(renderddl(types.set({ values: ["1", "2"] }))).toBe("SET( '1' , '2' )");
		}),
	);

	it("json", () => {
		expect(types.json()).toBe("JSON");
	});

	it("binary/varbinary", () => {
		expect(types.binary({ length: 16 })).toBe("BINARY(16)");
		expect(types.varbinary({ length: 32 })).toBe("VARBINARY(32)");
		expect(types.tinyblob()).toBe("TINYBLOB");
		expect(types.blob()).toBe("BLOB");
		expect(types.mediumblob()).toBe("MEDIUMBLOB");
		expect(types.longblob()).toBe("LONGBLOB");
	});
});

function renderAndCheck(sql: string, fragments: string[]) {
	for (const frag of fragments) {
		expect(sql).toContain(frag);
	}
}

describe("Mysql DDL generation", () => {
	const db = getDB();

	it("mysql dbddl", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"yyy",
				[
					{
						name: "id",
						sqltype: types.bigint(),
						opts: MysqlDialect.colopts(
							{
								primary: true,
								autoincr: true,
							},
							{
								columnFormat: "FIXED",
								check: {
									frags: rawsql`id % 2 = 0`,
									enforced: false,
								},
							},
						),
					},
					{
						name: "name",
						sqltype: types.varchar({ length: 64 }),
						opts: builders.col().set("unique", true).finish(),
					},
				],
				MysqlDialect.tableopts({
					temp: true,
					ifNotExists: true,
					compression: "LZ4",
					characterSet: "utf8mb4",
				}),
			),
		);
		console.log(sql);
	});

	it(
		"addtable basic",
		wrap(() => {
			const sql = renderddl(
				mkdbddl(dbctx, db).addtable(
					"users",
					[
						{
							name: "id",
							sqltype: types.bigint(),
							opts: MysqlDialect.colopts({ primary: true, autoincr: true }),
						},
						{
							name: "email",
							sqltype: types.varchar({ length: 255 }),
							opts: { unique: true },
						},
					],
					MysqlDialect.tableopts({
						ifNotExists: true,
						engine: "InnoDB",
						comment: "User table",
					}),
				),
			);
			console.log(sql);
			const expectations = [
				"CREATE TABLE IF NOT EXISTS",
				"`users`",
				"`id` BIGINT NOT NULL AUTO_INCREMENT",
				"`email` VARCHAR(255) NOT NULL UNIQUE",
				"PRIMARY KEY (`id`)",
				"ENGINE = InnoDB",
				"COMMENT =  'User table'",
			];
			renderAndCheck(sql, expectations);
		}),
	);

	it(
		"addtable with temporary and other options",
		wrap(() => {
			const sql = renderddl(
				mkdbddl(dbctx, db).addtable(
					"tmp",
					[{ name: "data", sqltype: types.text() }],
					MysqlDialect.tableopts({
						temp: true,
						compression: "ZLIB",
						characterSet: "utf8mb4",
						collate: "utf8mb4_unicode_ci",
						rowFormat: "DYNAMIC",
						insertMethod: "LAST",
					}),
				),
			);
			console.log(sql);
			renderAndCheck(sql, [
				"CREATE TEMPORARY TABLE",
				"`tmp`",
				"CHARACTER SET = utf8mb4",
				"COLLATE = utf8mb4_unicode_ci",
				"COMPRESSION = 'ZLIB'",
				"ROW_FORMAT = DYNAMIC",
				"INSERT_METHOD = LAST",
			]);
		}),
	);

	it(
		"addtable with check constraint on table",
		wrap(() => {
			const sql = renderddl(
				mkdbddl(dbctx, db).addtable(
					"products",
					[{ name: "price", sqltype: types.int() }],
					MysqlDialect.tableopts({
						check: {
							frags: rawsql`price > 0`,
							enforced: true,
						},
					}),
				),
			);
			console.log(sql);
			renderAndCheck(sql, ["CHECK(", "price > 0", "ENFORCED", "`price` INT NOT NULL"]);
		}),
	);

	it(
		"addcol with various options",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "users" });
			const sql = renderddl(
				tableddl.addcol({
					name: "age",
					sqltype: types.int(),
					opts: MysqlDialect.colopts(
						{ nullable: true, comment: "user age" },
						{
							invisible: true,
							collate: "utf8_general_ci",
							columnFormat: "FIXED",
							storage: "DISK",
						},
					),
				}),
			);
			console.log(sql);
			renderAndCheck(sql, [
				"ALTER TABLE",
				"ADD COLUMN",
				"`age` INT",
				"INVISIBLE",
				"COMMENT  'user age'",
				"COLLATE utf8_general_ci",
				"COLUMN_FORMAT FIXED",
				"STORAGE DISK",
			]);
			expect(sql).not.toContain("NOT NULL");
		}),
	);

	it(
		"addcol generated always as",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "orders" });
			const sql = renderddl(
				tableddl.addcol({
					name: "total",
					sqltype: types.decimal({ precision: 10, scale: 2 }),
					opts: {
						extra: {
							as: rawsql`price * quantity`,
						},
					},
				}),
			);
			console.log(sql);
			renderAndCheck(sql, ["GENERATED ALWAYS AS (", "price * quantity"]);
		}),
	);

	it(
		"addcol with check constraint and engine attributes",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "items" });
			const sql = renderddl(
				tableddl.addcol({
					name: "code",
					sqltype: types.varchar({ length: 10 }),
					opts: MysqlDialect.colopts(
						{},
						{
							check: {
								frags: rawsql`code LIKE 'A%'`,
								enforced: true,
							},
							engineAttribute: "custom",
							secondaryEngineAttribute: "sec",
						},
					),
				}),
			);
			console.log(sql);
			renderAndCheck(sql, [
				"CHECK(",
				"code LIKE 'A%'",
				"ENFORCED",
				"ENGINE_ATTRIBUTE  'custom'",
				"SECONDARY_ENGINE_ATTRIBUTE  'sec'",
			]);
		}),
	);

	it(
		"renamecol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "users" });
			const sql = renderddl(tableddl.renamecol("old", "new"));
			console.log(sql);
			renderAndCheck(sql, ["ALTER TABLE", "RENAME COLUMN `old` TO `new`"]);
		}),
	);

	it(
		"modcoltype",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "users" });
			const sql = renderddl(tableddl.modcoltype("email", "VARCHAR(320)"));
			console.log(sql);
			renderAndCheck(sql, ["ALTER TABLE", "MODIFY COLUMN", "`email`", "VARCHAR(320)"]);
		}),
	);

	it(
		"dropcol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "users" });
			const sql = renderddl(tableddl.dropcol("deprecated"));
			console.log(sql);
			renderAndCheck(sql, ["ALTER TABLE", "DROP COLUMN", "`deprecated`"]);
		}),
	);

	it(
		"addindex unique with options",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "users" });
			const sql = renderddl(
				tableddl.addindex("idx_username", ["username"], {
					kind: "UNIQUE",
					type: "BTREE",
					keyBlockSize: 2048,
					comment: "username unique",
					invisible: true,
					algorithm: "INPLACE",
					lock: "SHARED",
				}),
			);
			console.log(sql);
			renderAndCheck(sql, [
				"CREATE UNIQUE INDEX",
				"`idx_username`",
				"ON `users`",
				"( `username` )",
				"KEY_BLOCK_SIZE = 2048",
				"USING BTREE",
				"COMMENT =  'username unique'",
				"INVISIBLE",
				"ALGORITHM = INPLACE",
				"LOCK = SHARED",
			]);
		}),
	);

	it(
		"addindex fulltext with parser",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "articles" });
			const sql = renderddl(
				tableddl.addindex("ft_idx", ["title", "body"], {
					kind: "FULLTEXT",
					parser: "ngram",
				}),
			);
			console.log(sql);
			renderAndCheck(sql, [
				"CREATE FULLTEXT INDEX",
				"( `title` , `body` )",
				"WITH PARSER = ngram",
			]);
		}),
	);

	it(
		"dropindex",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "users" });
			const sql = renderddl(tableddl.dropindex("idx_name"));
			console.log(sql);
			renderAndCheck(sql, ["DROP INDEX", "`idx_name`", "ON `users`"]);
		}),
	);

	it("addtable with tablespace and union", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"distributed",
				[{ name: "id", sqltype: types.int() }],
				MysqlDialect.tableopts({
					tablespace: { name: "ts_disk", kind: "DISK" },
					union: ["t1", "t2"],
				}),
			),
		);
		console.log(sql);
		renderAndCheck(sql, ["TABLESPACE `ts_disk` STORAGE DISK", "UNION = (`t1`,`t2`)"]);
	});

	it("addtable key/max/min rows with fragments", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"metrics",
				[{ name: "value", sqltype: types.bigint() }],
				MysqlDialect.tableopts({
					autoExtendSize: rawsql`1024 * 2`,
					maxRows: 1000000,
					minRows: 0,
					keyBlockSize: 16,
				}),
			),
		);
		console.log(sql);
		renderAndCheck(sql, [
			"AUTOEXTEND_SIZE = ( 1024 * 2 )",
			"MAX_ROWS = 1000000",
			"MIN_ROWS = 0",
			"KEY_BLOCK_SIZE = 16",
		]);
	});
});



