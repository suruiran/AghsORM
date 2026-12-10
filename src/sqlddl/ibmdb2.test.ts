import { describe, it, expect } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, Ibmdb2Dialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

const types = Ibmdb2Dialect.types;

function makeDB() {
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
	db.name = "testdb";
	db.options = {} as any;
	db.options.driverkind = "ibmdb2";
	return db;
}

const dbctx = _mkdbctx("ibmdb2");
const renderddl = _mkrenderddl("ibmdb2");

describe("IBM DB2 DDL generation", () => {
	const db = makeDB();
	it("basic data types", () => {
		expect(types.smallint()).toBe("SMALLINT");
		expect(types.int()).toBe("INT");
		expect(types.bigint()).toBe("BIGINT");
		expect(types.decimal()).toBe("DECIMAL");
		expect(types.decimal({ precision: 12 })).toBe("DECIMAL(12)");
		expect(types.decimal({ precision: 12, scale: 3 })).toBe("DECIMAL(12,3)");
		expect(types.numeric({ precision: 5, scale: 2 })).toBe("NUMERIC(5,2)");
		expect(types.float()).toBe("FLOAT");
		expect(types.float({ n: 25 })).toBe("FLOAT(25)");
		expect(types.double()).toBe("DOUBLE");
		expect(types.real()).toBe("REAL");
		expect(types.decfloat()).toBe("DECFLOAT");
		expect(types.decfloat({ n: 34 })).toBe("DECFLOAT(34)");

		expect(types.char()).toBe("CHAR");
		expect(types.char({ length: 10 })).toBe("CHAR(10)");
		expect(types.char({ length: 20, encoding: "SBCS" })).toBe("CHAR(20) FOR SBCS DATA");
		expect(types.char({ length: 20, encoding: "UTF8" })).toBe("CHAR(20) CCSID 1208");
		expect(types.varchar({ length: 100 })).toBe("VARCHAR(100)");
		expect(types.clob({ length: 1024 })).toBe("CLOB(1024)");
		expect(types.binary({ length: 50 })).toBe("BINARY(50)");
		expect(types.varbinary({ length: 200 })).toBe("VARBINARY(200)");
		expect(types.blob({ length: 2048 })).toBe("BLOB(2048)");

		expect(types.date()).toBe("DATE");
		expect(types.time()).toBe("TIME");
		expect(types.timestamp()).toBe("TIMESTAMP");
		expect(types.timestamp({ precision: 6 })).toBe("TIMESTAMP(6)");
		expect(types.timestamp({ precision: 12, withtz: true })).toBe(
			"TIMESTAMP(12) WITH TIME ZONE",
		);
		expect(types.timestamp({ withtz: false })).toBe("TIMESTAMP WITHOUT TIME ZONE");
		expect(types.rowid()).toBe("ROWID");
	});

	it("generated column", () => {
		const fragments = mkdbddl(dbctx, db).addtable("gen_test", [
			{ name: "a", sqltype: types.int() },
			{ name: "b", sqltype: types.int() },
			{
				name: "sum_ab",
				sqltype: types.int(),
				opts: Ibmdb2Dialect.colopts(
					{},
					{
						as: {
							expr: rawsql`"a" + "b"`,
						},
					},
				),
			},
		]);
		const sql = renderddl(fragments);
		console.log(sql);
		expect(sql).toContain('"sum_ab" INT NOT NULL GENERATED ALWAYS AS ( "a" + "b" )');
	});

	it("column with fieldproc, security label, implicitly hidden", () => {
		const fragments = mkdbddl(dbctx, db).addtable("secure_data", [
			{
				name: "encrypted",
				sqltype: types.varchar({ length: 200 }),
				opts: Ibmdb2Dialect.colopts(
					{ nullable: false },
					{
						fieldproc: "ENCRYPT_PROC",
						asSecurityLabel: true,
						implicitlyHidden: true,
					},
				),
			},
		]);
		const sql = renderddl(fragments);
		console.log(sql);
		expect(sql).toContain("FIELDPROC ENCRYPT_PROC");
		expect(sql).toContain("AS SECURITY LABEL");
		expect(sql).toContain("IMPLICITLY HIDDEN");
	});

	it("create index with all options", () => {
		const tableDdl = mktableddl(dbctx, db, { schema: "", name: "orders" });
		const idxFrag = tableDdl.addindex("idx_ord_date", ["order_date", "status"], {
			unique: true,
			include: ["customer_id"],
			cluster: true,
			partitioned: "RANGE",
			padded: true,
			define: true,
			compress: true,
			includeNull: true,
		});
		const sql = renderddl(idxFrag);
		console.log(sql);
		expect(sql).toContain("CREATE UNIQUE INDEX");
		expect(sql).toContain('"idx_ord_date"');
		expect(sql).toContain(`ON "orders" ("order_date", "status")`);
		expect(sql).toContain(`INCLUDE ("customer_id")`);
		expect(sql).toContain("CLUSTER");
		expect(sql).toContain("PARTITIONED");
		expect(sql).toContain("PADDED");
		expect(sql).toContain("DEFINE YES");
		expect(sql).toContain("COMPRESS YES");
		expect(sql).toContain("INCLUDE NULL KEYS");
	});

	it("drop index", () => {
		const tableDdl = mktableddl(dbctx, db, { schema: "", name: "orders" });
		const dropFrag = tableDdl.dropindex("idx_old");
		const sql = renderddl(dropFrag);
		console.log(sql);
		expect(sql).toContain('DROP INDEX "idx_old"');
		expect(sql).toContain('ON "orders"');
	});

	it("alter table operations", () => {
		const tableDdl = mktableddl(dbctx, db, { schema: "", name: "employees" });

		// add column
		const addCol = tableDdl.addcol({
			name: "note",
			sqltype: types.varchar({ length: 500 }),
		});
		const addColSql = renderddl(addCol);
		console.log(addColSql);
		expect(addColSql).toContain(
			'ALTER TABLE "employees" ADD COLUMN "note" VARCHAR(500) NOT NULL',
		);

		// modify column type
		const modType = tableDdl.modcoltype("note", "CLOB(1000)");
		const modTypeSql = renderddl(modType);
		console.log(modTypeSql);
		expect(modTypeSql).toBe(
			'ALTER TABLE "employees" ALTER COLUMN "note" SET DATA TYPE CLOB(1000)',
		);

		// rename column
		const rename = tableDdl.renamecol("note", "remarks");
		const renameSql = renderddl(rename);
		console.log(renameSql);
		expect(renameSql).toBe('ALTER TABLE "employees" RENAME COLUMN "note" TO "remarks"');

		// drop column
		const drop = tableDdl.dropcol("remarks");
		const dropSql = renderddl(drop);
		console.log(dropSql);
		expect(dropSql).toBe('ALTER TABLE "employees" DROP COLUMN "remarks"');
	});

	it("create table covering all in/volatile/logged/append/compress variants", () => {
		const fragments = mkdbddl(dbctx, db).addtable(
			"full_options",
			[
				{
					name: "id",
					sqltype: types.int(),
					opts: Ibmdb2Dialect.colopts({ primary: true, autoincr: true }),
				},
				{ name: "val", sqltype: types.decimal({ precision: 5, scale: 2 }) },
			],
			Ibmdb2Dialect.tableopts({
				in: { accelerator: "ACCEL1" },
				editproc: { name: "EP1", withRowAttrs: false },
				validproc: "VP1",
				audit: "CHANGES",
				obid: 10,
				dataCapture: "NONE",
				withRestrictOnDrop: false,
				volatile: { enable: false },
				logged: false,
				compress: "YES FIXEDLENGTH",
				append: false,
				dssizeInGB: 32,
				pageenum: "RELATIVE",
				keyLabel: "KL2",
				period: {
					kind: "BUSINESS_TIME",
					start: "bt_start",
					end: "bt_end",
					inclusive: true,
				},
				check: rawsql`"val" IS NOT NULL`,
			}),
		);

		const sql = renderddl(fragments);
		console.log(sql);
		expect(sql).toContain('CREATE TABLE "full_options"');
		expect(sql).toContain('IN ACCELERATOR "ACCEL1"');
		expect(sql).toContain("EDITPROC EP1 WITHOUT ROW ATTRIBUTES");
		expect(sql).toContain("VALIDPROC VP1");
		expect(sql).toContain("AUDIT CHANGES");
		expect(sql).toContain("OBID 10");
		expect(sql).toContain("DATA CAPTURE NONE");
		expect(sql).not.toContain("WITH RESTRICT ON DROP");
		expect(sql).toContain("NOT VOLATILE");
		expect(sql).not.toContain("CARDINALITY");
		expect(sql).toContain("NOT LOGGED");
		expect(sql).toContain("COMPRESS YES FIXEDLENGTH");
		expect(sql).toContain("APPEND NO");
		expect(sql).toContain("DSSIZE 32G");
		expect(sql).toContain("PAGENUM RELATIVE");
		expect(sql).toContain("KEY LABEL KL2");
		expect(sql).toContain('PERIOD BUSINESS_TIME ( "bt_start", "bt_end" INCLUSIVE )');
		expect(sql).toContain('CHECK( "val" IS NOT NULL )');
	});
});



