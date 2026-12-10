import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import { Fragments, Frags, mksqlfrag } from "../frag.js";
import { rawsql } from "../types.js";
import type { TableRef } from "../table.js";
import type { DDLDriverInfo, SqlDBKind } from "./drivers.js";
import type { Database } from "./types.js";

interface Impl {
	mktable(table: TableRef): {
		addcol(col: IDDLCol): Fragments;
		modcoltype(from: string, sqltype: string): Fragments;
		renamecol(from: string, to: string): Fragments;
		dropcol(name: string): Fragments;

		addindex(name: string, cols: string[], opts?: Record<string, any>): Fragments;
		dropindex(name: string): Fragments;
	};

	addtable(name: string, cols: IDDLCol[], opts?: Record<string, any>): Fragments;
}

export const impls: Map<SqlDBKind, (ctx: DBContext, db: Database) => Impl> =
	new Map();

export function register(
	kind: SqlDBKind,
	impl: (ctx: DBContext, db: Database) => Impl,
) {
	impls.set(kind, impl);
}

export function coltosql(
	ctx: DBContext,
	driver: DDLDriverInfo,
	items: Fragments,
	col: IDDLCol,
	fn: (ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) => void,
): Fragments {
	items.push(mksqlfrag(driver.quote!("id", col.name)));
	if (col.sqltype instanceof Fragments) {
		items.push(...col.sqltype);
	} else {
		items.push(mksqlfrag(col.sqltype));
	}
	if (col.opts == undefined) {
		col.opts = {};
	}
	fn(ctx, items, col.opts);
	return items;
}

export function pushdefault(items: Fragments, opts: NonNullable<IDDLCol["opts"]> & { numbool?: boolean }) {
	const defaultv = opts.default;
	switch (typeof defaultv) {
		case "undefined": {
			return;
		}
		case "bigint":
		case "number": {
			items.push(mksqlfrag(`DEFAULT ${defaultv}`));
			return;
		}
		case "boolean":
			{
				let bv = "";
				if (opts?.numbool) {
					bv = defaultv ? "1" : "0";
				} else {
					bv = defaultv ? "TRUE" : "FALSE";
				}
				items.push(mksqlfrag(`DEFAULT ${bv}`));
				return;
			}
		case "string": {
			items.push(...rawsql`DEFAULT ${mksqlfrag(defaultv, "stringliteral")}`);
			return;
		}
		default: {
			if (defaultv === null) {
				items.push(mksqlfrag(`DEFAULT NULL`));
				return;
			}
			if (defaultv instanceof Fragments) {
				items.push(mksqlfrag(`DEFAULT(`));
				items.push(...defaultv);
				items.push(mksqlfrag(`)`));
				return;
			}
			throw new Error(`sqlddl: Unexpected default value type: ${typeof defaultv}`);
		}
	}
}

export function quotetablename(driver: DDLDriverInfo, name: string | TableRef) {
	if (typeof name === "string") {
		const idx = name.indexOf(".");
		if (idx === -1) {
			return driver.quote!("id", name);
		}
		return `${driver.quote!("id", name.substring(0, idx).trim())}.${driver.quote!("id", name.substring(idx + 1).trim())}`;
	}
	if (!name.schema) {
		return driver.quote!("id", name.name);
	}
	return `${driver.quote!("id", name.schema)}.${driver.quote!("id", name.name)}`;
}

export function execdefines(items: Fragments, defines: (() => void)[]) {
	const len = defines.length;
	let i = 0;
	for (const fn of defines) {
		fn();
		i++;
		if (i < len) {
			items.push(mksqlfrag(`,\n`));
		} else {
			items.push(mksqlfrag(`\n`));
		}
	}
}

function pushv(ctx: DBContext, items: Fragments, v: any, opts?: { numbool?: boolean }) {
	if (v == null) {
		items.push(mksqlfrag("NULL"));
		return;
	}
	if (v instanceof Fragments) {
		items.push(Frags.parenthesis.left);
		items.push(...v);
		items.push(Frags.parenthesis.right);
		return;
	}

	switch (typeof v) {
		case "bigint":
		case "number": {
			items.push(mksqlfrag(`${v}`));
			return;
		}
		case "boolean": {
			if (opts?.numbool) {
				items.push(mksqlfrag(v ? "1" : "0"));
			} else {
				items.push(mksqlfrag(v ? "TRUE" : "FALSE"));
			}
			return;
		}
		case "string": {
			items.push(mksqlfrag(v, "stringliteral"));
			return;
		}
		default: {
			throw new Error(`Unknown type ${typeof v}`);
		}
	}
}

export function pushwith(
	ctx: DBContext,
	items: Fragments,
	obj: Record<string, any>,
	opts?: { numbool?: boolean },
) {
	const kvs = Object.entries(obj);
	if (kvs.length > 0) {
		items.push(mksqlfrag(`WITH (`));
		let i = 0;
		for (const [ek, ev] of kvs) {
			items.push(mksqlfrag(`${ek} =`));
			pushv(ctx, items, ev, opts);
			i++;
			if (i < kvs.length) {
				items.push(mksqlfrag(`, `));
			}
		}
		items.push(mksqlfrag(`)`));
	}
}



