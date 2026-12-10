import { describe, it, expect } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, DuckdbDialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

const types = DuckdbDialect.types;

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
	db.options.driverkind = "duckdb";
	return db;
}

function wrap(fnc: () => void) {
	return fnc;
}

const dbctx = _mkdbctx("duckdb");
const renderddl = _mkrenderddl("duckdb");

describe(
	"DuckDB DDL generation",
	wrap(() => {
		it("simple table with few types", () => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"users",
				[
					{
						name: "id",
						sqltype: types.integer({ unsigned: true }),
						opts: DuckdbDialect.colopts({
							primary: true,
							default: rawsql`nextval('users_id_seq')`,
						}),
					},
					{
						name: "name",
						sqltype: types.varchar({ length: 30 }),
					},
					{
						name: "age",
						sqltype: types.smallint({ unsigned: true }),
					},
					{
						name: "email",
						sqltype: types.varchar({ length: 50 }),
						opts: DuckdbDialect.colopts({ unique: true }),
					},
					{
						name: "created_at",
						sqltype: types.timestamp(),
						opts: DuckdbDialect.colopts({ default: rawsql`CURRENT_TIMESTAMP` }),
					},
					{
						name: "active",
						sqltype: types.boolean(),
						opts: DuckdbDialect.colopts({ default: true }),
					},
				],
				DuckdbDialect.tableopts({
					temp: true,
					ifNotExists: true,
					check: rawsql`"age" >= 18`,
				}),
			);

			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain('CREATE TEMPORARY TABLE IF NOT EXISTS "users"');
			expect(sql).toContain("\"id\" UINTEGER NOT NULL DEFAULT( nextval('users_id_seq') )");
			expect(sql).toContain('PRIMARY KEY ("id")');
			expect(sql).toContain('CHECK( "age" >= 18 )');
		});

		it("generated column", () => {
			const fragments = mkdbddl(dbctx, makeDB()).addtable("products", [
				{
					name: "id",
					sqltype: types.integer(),
					opts: DuckdbDialect.colopts({ primary: true }),
				},
				{
					name: "price",
					sqltype: types.double(),
					opts: DuckdbDialect.colopts({ nullable: false }),
				},
				{
					name: "tax",
					sqltype: types.double(),
					opts: DuckdbDialect.colopts(
						{},
						{ as: { frag: rawsql`"price" * 0.2`, virtual: true } },
					),
				},
			]);

			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain('"tax" DOUBLE GENERATED ALWAYS AS( "price" * 0.2 ) VIRTUAL');
		});

		it("create/drop index", () => {
			const table = mktableddl(dbctx, makeDB(), { schema: "main", name: "xxx" });
			const idxFrag = table.addindex("idx_username", ["username"], {
				unique: true,
				ifNotExists: true,
			});
			const dropFrag = table.dropindex("idx_username");

			const createSQL = renderddl(idxFrag);
			console.log(createSQL);
			expect(createSQL).toContain("CREATE UNIQUE INDEX IF NOT EXISTS");
			expect(createSQL).toContain('"idx_username"');
			expect(createSQL).toContain('ON "main"."xxx"');
			expect(createSQL).toContain('("username")');

			const dropSQL = renderddl(dropFrag);
			console.log(dropSQL);
			expect(dropSQL).toContain("DROP INDEX IF EXISTS");
			expect(dropSQL).toContain('"idx_username"');
		});

		it(
			"alter table operations",
			wrap(() => {
				const table = mktableddl(
					dbctx,
					makeDB(),
					{ schema: "main", name: "users" });

				// add column
				const add = table.addcol({
					name: "bio",
					sqltype: types.varchar({ length: 200 }),
					opts: DuckdbDialect.colopts({ default: "" }),
				});
				const addSQL = renderddl(add);
				console.log(addSQL);
				expect(addSQL).toContain(
					'ALTER TABLE "main"."users" ADD COLUMN "bio" VARCHAR(200) NOT NULL DEFAULT  \'\' ',
				);

				// rename column
				const rename = table.renamecol("bio", "description");
				const renameSql = renderddl(rename);
				console.log(renameSql);
				expect(renameSql).toBe(
					'ALTER TABLE "main"."users" RENAME COLUMN "bio" TO "description"',
				);

				// alter column type
				const alterType = table.modcoltype("description", "TEXT");
				const alterTypeSql = renderddl(alterType);
				console.log(alterTypeSql);
				expect(alterTypeSql).toBe(
					'ALTER TABLE "main"."users" ALTER COLUMN "description" SET DATA TYPE TEXT',
				);

				// drop column
				const drop = table.dropcol("description");
				const dropSql = renderddl(drop);
				console.log(dropSql);
				expect(dropSql).toBe(
					'ALTER TABLE "main"."users" DROP COLUMN IF EXISTS "description"',
				);
			}),
		);

		it(
			"create sequence",
			wrap(() => {
				const seq = DuckdbDialect.createseq("my_seq", {
					start: 10,
					incr: 5,
					maxval: 1000n,
					cycle: true,
				});
				const sql = renderddl(seq).replace(/\s+/g, " ");
				console.log(sql);
				expect(sql).toContain("CREATE SEQUENCE");
				expect(sql).toContain('"my_seq"');
				expect(sql).toContain("START WITH 10");
				expect(sql).toContain("INCREMENT BY 5");
				expect(sql).toContain("MAXVALUE 1000");
				expect(sql).toContain("CYCLE");
			}),
		);

		it(
			"sequence without optional parameters",
			wrap(() => {
				const seq = DuckdbDialect.createseq("simple_seq");
				const sql = renderddl(seq);
				console.log(sql);
				expect(sql).toContain("START WITH  1");
				expect(sql).toContain("INCREMENT BY  1");
				expect(sql).not.toContain("MAXVALUE");
				expect(sql).not.toContain("CYCLE");
			}),
		);

		it("table without primary key", () => {
			const fragments = mkdbddl(dbctx, makeDB()).addtable("logs", [
				{ name: "message", sqltype: types.varchar() },
			]);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).not.toContain("PRIMARY KEY");
			expect(sql).toContain('"message"');
		});
	}),
);




