import { describe, it, expect } from "vitest";

import { mktableddl, mkdbddl } from "./index.js";
import { rawsql, ClickhouseDialect } from "../index.js";
import { _mkdbctx, _mkrenderddl } from "./test.common.js";

const types = ClickhouseDialect.types;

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
	db.options.driverkind = "clickhouse";
	return db;
}

const dbctx = _mkdbctx("clickhouse");
const renderddl = _mkrenderddl("clickhouse");

function wrap(fnc: () => void) {
	return fnc;
}

describe("ClickHouse DDL generation", () => {
	it(
		"simple table with few types",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"users",
				[
					{
						name: "id",
						sqltype: types.int64({ unsigned: true }),
						opts: ClickhouseDialect.colopts({ primary: true }),
					},
					{
						name: "name",
						sqltype: types.string(),
					},
					{
						name: "age",
						sqltype: types.int8(),
					},
					{
						name: "balance",
						sqltype: types.decimal({ precision: 18, scale: 2 }),
					},
					{
						name: "ts",
						sqltype: types.datetime64({ tz: "UTC", precision: 3 }),
					},
				],
				ClickhouseDialect.tableopts({
					ifNotExists: true,
					engine: "MergeTree()",
					orderBy: rawsql`id`,
				}),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("CREATE TABLE IF NOT EXISTS `users`");
			expect(sql).toContain("`id` UInt64");
			expect(sql).toContain("`name` String");
			expect(sql).toContain("`age` Int8");
			expect(sql).toContain("`balance` DECIMAL(18,2)");
			expect(sql).toContain("`ts` DateTime64 ( 3 ,  'UTC' )");
			expect(sql).toContain("PRIMARY KEY (`id`)");
			expect(sql).toContain("ENGINE = MergeTree()");
			expect(sql).toContain("ORDER BY( id )");
		}),
	);

	it(
		"nullable columns and defaults",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"items",
				[
					{
						name: "price",
						sqltype: types.float64(),
						opts: ClickhouseDialect.colopts({ nullable: true, default: rawsql`0.0` }),
					},
					{
						name: "tags",
						sqltype: types.array(types.string()),
						opts: ClickhouseDialect.colopts({ nullable: false }),
					},
				],
				ClickhouseDialect.tableopts({ engine: "MergeTree()", orderBy: rawsql`price` }),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("`price` Float64 DEFAULT( 0.0 )");
			expect(sql).toContain("`tags` Array(String)");
		}),
	);

	it(
		"column with comment, codec and TTL",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"events",
				[
					{
						name: "event_date",
						sqltype: types.date(),
						opts: ClickhouseDialect.colopts(
							{
								comment: "Event date",
							},
							{
								compress: "ZSTD",
								ttl: rawsql`event_date + INTERVAL 1 MONTH`,
							},
						),
					},
				],
				ClickhouseDialect.tableopts({ engine: "MergeTree()", orderBy: rawsql`event_date` }),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("COMMENT 'Event date'");
			expect(sql).toContain("CODEC(ZSTD)");
			expect(sql).toContain("TTL event_date + INTERVAL 1 MONTH");
		}),
	);

	it(
		"materialized and alias columns",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"calc",
				[
					{
						name: "a",
						sqltype: types.int32(),
					},
					{
						name: "b",
						sqltype: types.int32(),
					},
					{
						name: "sum_ab",
						sqltype: types.int32(),
						opts: ClickhouseDialect.colopts(
							{},
							{
								materialized: rawsql`a + b`,
							},
						),
					},
					{
						name: "alias_c",
						sqltype: types.int32(),
						opts: ClickhouseDialect.colopts(
							{},
							{
								alias: rawsql`a`,
							},
						),
					},
				],
				ClickhouseDialect.tableopts({ engine: "MergeTree()", orderBy: rawsql`a` }),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("`sum_ab` Int32 MATERIALIZED a + b");
			expect(sql).toContain("`alias_c` Int32 ALIAS a");
		}),
	);

	it(
		"table with CHECK and ASSUME constraints",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"products",
				[{ name: "price", sqltype: types.float64() }],
				ClickhouseDialect.tableopts({
					engine: "MergeTree()",
					orderBy: rawsql`price`,
					check: { name: "price_positive", frags: rawsql`price > 0` },
					assume: { name: "price_not_null", frags: rawsql`price IS NOT NULL` },
				}),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("CONSTRAINT `price_positive` CHECK price > 0");
			expect(sql).toContain("CONSTRAINT `price_not_null` ASSUME price IS NOT NULL");
		}),
	);

	it(
		"table with cluster and temporary",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"tmp_stats",
				[{ name: "x", sqltype: types.int32() }],
				ClickhouseDialect.tableopts({
					temp: true,
					cluster: "my_cluster",
					engine: "Memory()",
				}),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("CREATE TEMPORARY TABLE");
			expect(sql).toContain("ON CLUSTER `my_cluster`");
		}),
	);

	it(
		"index creation and deletion",
		wrap(() => {
			const db = makeDB();
			const table = mktableddl(dbctx, db, { schema: "", name: "aa" });

			// add index
			const addIdx = table.addindex("idx_event", ["event_type", "event_date"], {
				ifNotExists: true,
				type: "minmax",
				granularity: 4,
			});
			const addSql = renderddl(addIdx);
			console.log(addSql);
			expect(addSql).toContain(
				"ALTER TABLE `aa` ADD INDEX IF NOT EXISTS `idx_event` (`event_type`, `event_date`) TYPE minmax GRANULARITY 4",
			);

			// drop index
			const dropIdx = table.dropindex("idx_event");
			const dropSql = renderddl(dropIdx);
			console.log(dropSql);
			expect(dropSql).toContain("DROP INDEX IF EXISTS `idx_event`");
		}),
	);

	it(
		"alter table: add, modify, rename, drop column",
		wrap(() => {
			const db = makeDB();
			const table = mktableddl(dbctx, db, { schema: "", name: "aa" });

			// add column with TTL
			const addCol = table.addcol({
				name: "expires",
				sqltype: types.date(),
				opts: ClickhouseDialect.colopts({}, { ttl: rawsql`expires + INTERVAL 1 DAY` }),
			});
			const addColSql = renderddl(addCol);
			console.log(addColSql);
			expect(addColSql).toContain(
				"ADD COLUMN `expires` Date TTL expires + INTERVAL 1 DAY",
			);

			// modify column type
			const mod = table.modcoltype("name", "VARCHAR(255)");
			const modSql = renderddl(mod);
			console.log(modSql);
			expect(modSql).toContain("ALTER COLUMN `name` TYPE VARCHAR(255)");

			// rename column
			const rename = table.renamecol("old_name", "new_name");
			const renameSql = renderddl(rename);
			console.log(renameSql);
			expect(renameSql).toContain("RENAME COLUMN `old_name` TO `new_name`");

			// drop column
			const drop = table.dropcol("temp_col");
			const dropSql = renderddl(drop);
			console.log(dropSql);
			expect(dropSql).toContain("DROP COLUMN IF EXISTS `temp_col`");
		}),
	);

	it(
		"complex types: Enum, Map, Nullable",
		wrap(() => {
			const db = makeDB();
			const fragments = mkdbddl(dbctx, db).addtable(
				"complex",
				[
					{
						name: "status",
						sqltype: types.enum({ items: ["active", "inactive", "banned"] }),
					},
					{
						name: "props",
						sqltype: types.map(types.string(), types.nullable(types.int64())),
					},
				],
				ClickhouseDialect.tableopts({ engine: "MergeTree()", orderBy: rawsql`status` }),
			);
			const sql = renderddl(fragments);
			console.log(sql);
			expect(sql).toContain("Enum( 'active'  =  1 ,  'inactive'  =  2 ,  'banned'  =  3 )");
			expect(sql).toContain("Map(String, Nullable(Int64))");
		}),
	);
});



