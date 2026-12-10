import { describe, it, expect } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, MssqlDialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

const types = MssqlDialect.types;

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
	db.options.driverkind = "mssql";
	return db;
}

function wrap(fnc: () => void) {
	return fnc;
}

const dbctx = _mkdbctx("mssql");
const renderddl = _mkrenderddl("mssql");

describe("Mssql DDL generation", () => {
	const db = makeDB();

	it(
		"should generate CREATE TABLE with basic columns",
		wrap(() => {
			const db = makeDB();

			const frags = mkdbddl(dbctx, db).addtable("dbo.Users", [
				{
					name: "Id",
					sqltype: types.int(),
					opts: { primary: true, autoincr: true },
				},
				{
					name: "Name",
					sqltype: types.nvarchar({ length: "max" }),
					opts: { nullable: false },
				},
			]);
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("CREATE TABLE [dbo].[Users]");
			expect(sql).toContain("[Id] int IDENTITY NOT NULL");
			expect(sql).toContain("[Name] nvarchar(max) NOT NULL");
			expect(sql).toContain("PRIMARY KEY ([Id])");
		}),
	);

	it(
		"should generate column with FILESTREAM, SPARSE, MASKED, ENCRYPTED",
		wrap(() => {
			const db = makeDB();
			const frags = mkdbddl(dbctx, db).addtable("Users", [
				{
					name: "Content",
					sqltype: types.varbinary({ length: 32 }),
					opts: {
						nullable: true,
						extra: {
							filestream: true,
							sparse: true,
							maskedWith: "default()",
							encrypted: {
								key: "MyKey",
								type: "DETERMINISTIC",
								algorithm: "AEAD_AES_256_CBC_HMAC_SHA_256",
							},
						},
					},
				},
			]);
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("FILESTREAM");
			expect(sql).toContain("SPARSE");
			expect(sql).toContain("MASKED WITH (FUNCTION =  'default()' )");
			expect(sql).toContain("ENCRYPTED WITH (");
			expect(sql).toContain("KEY =  'MyKey'");
			expect(sql).toContain("ENCRYPTION_TYPE = DETERMINISTIC");
			expect(sql).toContain("ALGORITHM =  'AEAD_AES_256_CBC_HMAC_SHA_256'");
		}),
	);

	it(
		"should generate column with CHECK constraint",
		wrap(() => {
			const frags = mkdbddl(dbctx, db).addtable("dbo.xxx", [
				{
					name: "Price",
					sqltype: "money",
					opts: {
						nullable: false,
						extra: { check: rawsql`Price > 0` },
					},
				},
			]);
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("CHECK (");
			expect(sql).toContain("Price > 0");
		}),
	);

	it(
		"should generate ALTER TABLE ALTER COLUMN",
		wrap(() => {
			const tabddl = mktableddl(
				dbctx,
				makeDB(),
				{ schema: "dbo", name: "Production" });
			const frags = tabddl.modcoltype("name", types.nvarchar({ length: 320 }));
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("ALTER TABLE [dbo].[Production]");
			expect(sql).toContain("ALTER COLUMN [name] nvarchar(320)");
		}),
	);

	it(
		"should generate ALTER TABLE ADD column",
		wrap(() => {
			const tabddl = mktableddl(dbctx, makeDB(), { schema: "dbo", name: "Users" });
			const col = {
				name: "Description",
				sqltype: types.nvarchar({ length: 500 }),
				opts: { nullable: true },
			};
			const frags = tabddl.addcol(col);
			const sql = renderddl(frags);
			expect(sql).toContain("ALTER TABLE [dbo].[Users]");
			expect(sql).toContain("ADD [Description] nvarchar(500)");
		}),
	);

	it(
		"should generate ALTER TABLE ADD column with extensions",
		wrap(() => {
			const tabddl = mktableddl(dbctx, makeDB(), { schema: "dbo", name: "Docs" });
			const col = {
				name: "FileData",
				sqltype: types.varbinary({ length: 64 }),
				opts: {
					nullable: true,
					extra: {
						filestream: true,
						sparse: true,
						collate: "Latin1_General_100_BIN2_UTF8",
					},
				},
			};
			const frags = tabddl.addcol(col);
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("FILESTREAM");
			expect(sql).toContain("SPARSE");
			expect(sql).toContain("COLLATE Latin1_General_100_BIN2_UTF8");
		}),
	);

	it(
		"should generate sp_rename for column",
		wrap(() => {
			const tabddl = mktableddl(dbctx, makeDB(), { schema: "dbo", name: "Users" });
			const frags = tabddl.renamecol("oldName", "newName");
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("EXEC sp_rename");
			expect(sql).toContain("N'dbo.Users.oldName'");
			expect(sql).toContain("N'newName'");
		}),
	);

	it(
		"should generate ALTER TABLE DROP COLUMN",
		wrap(() => {
			const tabddl = mktableddl(dbctx, makeDB(), { schema: "dbo", name: "Users" });
			const frags = tabddl.dropcol("Description");
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("ALTER TABLE [dbo].[Users]");
			expect(sql).toContain("DROP COLUMN [Description]");
		}),
	);

	it(
		"should generate CREATE UNIQUE NONCLUSTERED INDEX with INCLUDE, WHERE, WITH",
		wrap(() => {
			const tabddl = mktableddl(
				dbctx,
				makeDB(),
				{ schema: "dbo", name: "Orders" });
			const frags = tabddl.addindex("IX_Orders_Status", ["CustomerId", "OrderDate"], {
				unique: true,
				clustered: false,
				include: ["TotalAmount", "Tax"],
				where: rawsql`Status = 'Active'`,
				with: { FILLFACTOR: 80, ONLINE: true },
			});
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("CREATE UNIQUE NONCLUSTERED INDEX [IX_Orders_Status]");
			expect(sql).toContain("ON [dbo].[Orders] ([CustomerId], [OrderDate])");
			expect(sql).toContain("INCLUDE ([TotalAmount], [Tax])");
			expect(sql).toContain("WHERE ( Status = 'Active' )");
			expect(sql).toContain("WITH ( FILLFACTOR = 80 ,  ONLINE = 1 )");
		}),
	);

	it(
		"should generate CREATE CLUSTERED INDEX",
		wrap(() => {
			const tabddl = mktableddl(dbctx, makeDB(), { schema: "dbo", name: "Logs" });
			const frags = tabddl.addindex("PK_Logs", ["Id"], {
				unique: true,
				clustered: true,
			});
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("CREATE UNIQUE CLUSTERED INDEX [PK_Logs]");
			expect(sql).toContain("ON [dbo].[Logs] ([Id])");
		}),
	);

	it(
		"should generate DROP INDEX IF EXISTS",
		wrap(() => {
			const tabddl = mktableddl(
				dbctx,
				makeDB(),
				{ schema: "dbo", name: "Orders" });
			const frags = tabddl.dropindex("IX_Orders_Status");
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("DROP INDEX IF EXISTS [IX_Orders_Status]");
			expect(sql).toContain("ON [dbo].[Orders]");
		}),
	);

	it(
		"should generate table CHECK constraint",
		wrap(() => {
			const frags = mkdbddl(dbctx, db).addtable(
				"dbo.Constrained",
				[
					{ name: "Age", sqltype: types.int(), opts: {} },
					{ name: "Country", sqltype: types.nvarchar({ length: 50 }), opts: {} },
				],
				{
					check: rawsql`Age >= 18 AND Country IS NOT NULL`,
				},
			);
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain("CHECK(");
			expect(sql).toContain("Age >= 18 AND Country IS NOT NULL");
		}),
	);

	it(
		"should generate CREATE TABLE with WITH options",
		wrap(() => {
			const frags = mkdbddl(dbctx, db).addtable(
				"dbo.Archived",
				[{ name: "Id", sqltype: types.int(), opts: { primary: true } }],
				{
					with: { DATA_COMPRESSION: "PAGE", FILESTREAM_ON: "fs_group" },
				},
			);
			const sql = renderddl(frags);
			console.log(sql);
			expect(sql).toContain(
				"WITH ( DATA_COMPRESSION = 'PAGE' ,  FILESTREAM_ON = 'fs_group' )",
			);
		}),
	);

	describe(
		"MssqlDialect.types",
		wrap(() => {
			it("decimal with precision and scale", () => {
				expect(types.decimal({ precision: 18, scale: 2 })).toBe("decimal(18,2)");
				expect(types.decimal({ precision: 10 })).toBe("decimal(10)");
				expect(types.decimal()).toBe("decimal");
			});
			it("float with n", () => {
				expect(types.float({ n: 53 })).toBe("float(53)");
				expect(types.float()).toBe("float");
			});
			it("datetime2 with precision", () => {
				expect(types.datetime2({ precision: 3 })).toBe("datetime2(3)");
				expect(types.datetime2()).toBe("datetime2");
			});
			it("varchar with length and max", () => {
				expect(types.varchar({ length: 255 })).toBe("varchar(255)");
				expect(types.varchar({ length: "max" })).toBe("varchar(max)");
				expect(types.varchar()).toBe("varchar");
			});
			it("nvarchar handling", () => {
				expect(types.nvarchar({ length: 50 })).toBe("nvarchar(50)");
			});
			it("money and smallmoney", () => {
				expect(types.money()).toBe("money");
				expect(types.smallmoney()).toBe("smallmoney");
			});
		}),
	);
});



