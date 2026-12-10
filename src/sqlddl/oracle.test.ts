import { describe, expect, it } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, OracleDialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

const dbctx = _mkdbctx("oracle");
const renderddl = _mkrenderddl("oracle");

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
	db.options.driverkind = "oracle";
	return db;
}

const types = OracleDialect.types;

function wrap(fnc: () => void) {
	return fnc;
}

function assertContains(sql: string, snippets: string[]) {
	for (const s of snippets) {
		expect(sql).toContain(s);
	}
}

describe("OracleDialect types", () => {
	it("char / varchar2", () => {
		expect(types.char({ length: 10 })).toBe("CHAR(10)");
		expect(types.varchar2({ length: 100, type: "BYTE" })).toBe("VARCHAR2(100 BYTE)");
		expect(types.nchar({ length: 5 })).toBe("NCHAR(5)");
		expect(types.nvarchar2({ length: 200, type: "CHAR" })).toBe("NVARCHAR2(200 CHAR)");
	});

	it("number", () => {
		expect(types.number()).toBe("NUMBER");
		expect(types.number({ precision: 9 })).toBe("NUMBER(9)");
		expect(types.number({ precision: 9, scale: 2 })).toBe("NUMBER(9, 2)");
	});

	it("float", () => {
		expect(types.float()).toBe("FLOAT");
		expect(types.float({ precision: 53 })).toBe("FLOAT(53)");
	});

	it("binary types", () => {
		expect(types.binaryfloat()).toBe("BINARY_FLOAT");
		expect(types.binarydouble()).toBe("BINARY_DOUBLE");
		expect(types.long()).toBe("LONG");
		expect(types.raw({ length: 16 })).toBe("RAW(16)");
	});

	it("date / timestamp", () => {
		expect(types.date()).toBe("DATE");
		expect(types.timestamp()).toBe("TIMESTAMP");
		expect(types.timestamp({ precision: 6 })).toBe("TIMESTAMP(6)");
		expect(types.timestamp({ withtz: true })).toBe("TIMESTAMP WITH TIME ZONE");
		expect(types.timestamp({ withtz: true, local: true, precision: 3 })).toBe(
			"TIMESTAMP(3) WITH LOCAL TIME ZONE",
		);
	});

	it("lob", () => {
		expect(types.blob()).toBe("BLOB");
		expect(types.clob()).toBe("CLOB");
		expect(types.nclob()).toBe("NCLOB");
	});

	it("rowid", () => {
		expect(types.rowid()).toBe("ROWID");
		expect(types.urowid({ length: 4000 })).toBe("UROWID(4000)");
	});

	it("interval", () => {
		expect(types.interval("YEAR", 2)).toBe("INTERVAL YEAR(2) TO MONTH");
		expect(types.interval("DAY", 3, { secondsPrecision: 6 })).toBe(
			"INTERVAL DAY(3) TO SECOND(6)",
		);
		expect(types.interval("DAY")).toBe("INTERVAL DAY TO SECOND");
	});
});

describe("Oracle DDL generation", () => {
	const db = getDB();

	it(
		"addtable simple with primary key and columns",
		wrap(() => {
			const sql = renderddl(
				mkdbddl(dbctx, db).addtable(
					"EMPLOYEES",
					[
						{
							name: "EMP_ID",
							sqltype: types.number({ precision: 10 }),
							opts: OracleDialect.colopts({ primary: true }), // will be NOT NULL
						},
						{
							name: "NAME",
							sqltype: types.varchar2({ length: 100 }),
							opts: { nullable: true, comment: "Employee name" }, // Oracle no comment inline? but handled
						},
						{
							name: "SALARY",
							sqltype: types.number({ precision: 8, scale: 2 }),
							opts: { default: rawsql`0` },
						},
					],
					OracleDialect.tableopts({
						temporary: false,
						collation: "USING_NLS_COMP",
					}),
				),
			);
			console.log(sql);
			assertContains(sql, [
				"CREATE TABLE",
				'"EMPLOYEES"',
				'"EMP_ID" NUMBER(10) NOT NULL',
				'"NAME" VARCHAR2(100)',
				'"SALARY" NUMBER(8, 2) DEFAULT( 0 ) NOT NULL',
				'PRIMARY KEY ("EMP_ID")',
				"DEFAULT COLLATE USING_NLS_COMP",
			]);
		}),
	);

	it("addtable with temporary, sharded, duplicated, immutable, sharing", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"TEMP_TABLE",
				[{ name: "ID", sqltype: types.float(), opts: {} }],
				OracleDialect.tableopts({
					temporary: true,
					sharded: true,
					duplicated: true,
					immutable: { value: true, blockchain: true },
					sharing: "DATA",
				}),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"CREATE TEMPORARY SHARDED DUPLICATED IMMUTABLE BLOCKCHAIN TABLE",
			'"TEMP_TABLE"',
			"SHARING = DATA",
		]);
	});

	it("addtable with table check constraint (Fragments)", () => {
		const checkExpr = rawsql`SALARY > 0 AND EMP_ID IS NOT NULL`;
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"CHK_TABLE",
				[{ name: "SALARY", sqltype: types.number() }],
				OracleDialect.tableopts({ check: checkExpr }),
			),
		);
		console.log(sql);
		assertContains(sql, ["CHECK(", "SALARY > 0 AND EMP_ID IS NOT NULL"]);
	});

	it("addtable with PERIOD FOR", () => {
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"PERIOD_TEST",
				[
					{ name: "ID", sqltype: types.number(), opts: { primary: true } },
					{ name: "START_DATE", sqltype: types.date() },
					{ name: "END_DATE", sqltype: types.date() },
				],
				OracleDialect.tableopts({
					period: {
						valid: "VALID_TIME",
						start: "START_DATE",
						end: "END_DATE",
					},
				}),
			),
		);
		console.log(sql);
		assertContains(sql, ["PERIOD FOR", '"VALID_TIME"', '("START_DATE" , "END_DATE")']);
	});

	it("addtable with collation, properties, memoptimize, parent", () => {
		const physical = rawsql`PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255`;
		const tableProps = rawsql`LOGGING`;
		const sql = renderddl(
			mkdbddl(dbctx, db).addtable(
				"PROPS_TABLE",
				[{ name: "COL1", sqltype: types.number() }],
				OracleDialect.tableopts({
					collation: "BINARY_CI",
					properties: { physical, table: tableProps },
					memoptimize: { read: true },
					parent: "PARENT_TABLE",
				}),
			),
		);
		console.log(sql);
		assertContains(sql, [
			"DEFAULT COLLATE BINARY_CI",
			"PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255",
			"LOGGING",
			"MEMOPTIMIZE FOR READ",
			"PARENT",
			'"PARENT_TABLE"',
		]);
	});

	it(
		"addcol with generated always as (virtual)",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T1" });
			const expr = rawsql`A * B`;
			const sql = renderddl(
				tableddl.addcol({
					name: "CALC",
					sqltype: types.number(),
					opts: {
						extra: {
							as: { frag: expr, virtual: true },
						},
					},
				}),
			);
			console.log(sql);
			assertContains(sql, ["GENERATED ALWAYS AS(", "A * B", ")", "VIRTUAL"]);
		}),
	);

	it(
		"addcol with collate, sort, invisible, encrypt, check, unique",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T2" });
			const encryptFrag = rawsql`USING 'AES256' 'some_salt'`;
			const checkFrag = rawsql`X > 0`;
			const sql = renderddl(
				tableddl.addcol({
					name: "X",
					sqltype: types.number(),
					opts: OracleDialect.colopts(
						{ unique: true, default: rawsql`10`, nullable: false },
						{
							collate: "BINARY_CI",
							sort: true,
							invisible: true,
							encrypt: encryptFrag,
							check: checkFrag,
						},
					),
				}),
			);
			console.log(sql);
			assertContains(sql, [
				'"X" NUMBER',
				"COLLATE BINARY_CI",
				"SORT",
				"INVISIBLE",
				"DEFAULT( 10 )",
				"ENCRYPT",
				"USING 'AES256' 'some_salt'",
				"NOT NULL",
				"UNIQUE",
				"CHECK (",
				"X > 0",
			]);
		}),
	);

	it(
		"renamecol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T3" });
			const sql = renderddl(tableddl.renamecol("OLD", "NEW"));
			console.log(sql);
			assertContains(sql, ["ALTER TABLE", '"T3"', "RENAME COLUMN", '"OLD" TO "NEW"']);
		}),
	);

	it(
		"modcoltype",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T4" });
			const sql = renderddl(tableddl.modcoltype("COL", "VARCHAR2(50 BYTE)"));
			console.log(sql);
			assertContains(sql, ["ALTER TABLE", '"T4"', "MODIFY", '"COL" VARCHAR2(50 BYTE)']);
		}),
	);

	it(
		"dropcol",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T5" });
			const sql = renderddl(tableddl.dropcol("COL_TO_DROP"));
			console.log(sql);
			assertContains(sql, ["ALTER TABLE", '"T5"', "DROP COLUMN", '"COL_TO_DROP"']);
		}),
	);

	it(
		"addindex unique with usable and deferred",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T6" });
			const sql = renderddl(
				tableddl.addindex("IDX_UNIQUE", ["COL1", "COL2"], {
					type: "UNIQUE",
					usable: true,
					deferred: false,
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"CREATE UNIQUE INDEX",
				'"IDX_UNIQUE"',
				"ON",
				'"T6"',
				'("COL1", "COL2")',
				"USABLE",
				"IMMEDIATE INVALIDATION",
			]);
		}),
	);

	it(
		"addindex bitmap unusable deferred",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "", name: "T7" });
			const sql = renderddl(
				tableddl.addindex("IDX_BIT", ["FLAG"], {
					type: "BITMAP",
					usable: false,
					deferred: true,
				}),
			);
			console.log(sql);
			assertContains(sql, [
				"CREATE BITMAP INDEX",
				'"IDX_BIT"',
				'("FLAG")',
				"UNUSABLE",
				"DEFERRED INVALIDATION",
			]);
		}),
	);

	it(
		"dropindex",
		wrap(() => {
			const tableddl = mktableddl(dbctx, db, { schema: "XX", name: "T8" });
			const sql = renderddl(tableddl.dropindex("IDX_NAME"));
			console.log(sql);
			assertContains(sql, ["DROP INDEX", '"IDX_NAME"']);
		}),
	);
});



