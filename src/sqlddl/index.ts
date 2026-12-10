import type { DBContext } from "../types.js";
import type { ITableDDL, IDBDDL } from "../ddl.js";
import type { SqlDBKind } from "./drivers.js";
import type { Database } from "./types.js";
import type { TableRef } from "../table.js";
import { impls } from "./common.js";
import "./duckdb.js";
import "./ibmdb2.js";
import "./mssql.js";
import "./mysql.js";
import "./oracle.js";
import "./sqlite.js";
import "./postgres.js";
import "./clickhouse.js";

export function mktableddl(
	ctx: DBContext,
	db: Database,
	table: TableRef,
): ITableDDL<string> {
	const impl = impls.get(db.options.driverkind as SqlDBKind)!(ctx, db);
	const tableimpl = impl.mktable(table);
	return {
		addcol(col) {
			return tableimpl.addcol(col);
		},
		modcoltype(from, to) {
			return tableimpl.modcoltype(from, to);
		},
		renamecol(from, to) {
			return tableimpl.renamecol(from, to);
		},
		dropcol(name) {
			return tableimpl.dropcol(name);
		},
		addindex(name, cols, opts) {
			return tableimpl.addindex(name, cols, opts);
		},
		dropindex(name) {
			return tableimpl.dropindex(name);
		},
	};
}

export function mkdbddl(ctx: DBContext, db: Database): IDBDDL {
	const impl = impls.get(db.options.driverkind as SqlDBKind)!(ctx, db);
	return {
		addtable(name, cols, opts) {
			return impl.addtable(name, cols, opts);
		},
	};
}
