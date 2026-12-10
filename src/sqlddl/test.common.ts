import type { DBContext } from "../types.js";
import type { Fragments } from "../frag.js";

import type { SqlDBKind } from "./drivers.js";
import { DDLDriverMap } from "./drivers.js";

export function _mkdbctx(kind: SqlDBKind) {
	const dbctx: DBContext = {
		quote: DDLDriverMap.get(kind)!.quote!,
		register: function (): void {
			// no-op: tests assert rendered fragments via _mkrenderddl
		},
		addtable(name, cols, opts) {
			console.log(name, cols);
			return {} as any;
		},
	};
	return dbctx;
}

export function _mkrenderddl(kind: SqlDBKind) {
	const quote = DDLDriverMap.get(kind)!.quote!;
	return (frags: Fragments) => {
		const tmp = [] as string[];
		const len = frags.length;
		let i = 0;
		for (const ele of frags) {
			if (ele.$kind === "sql") {
				let sql = ele.sql;
				if (ele.sqlkind) {
					sql = quote(ele.sqlkind, sql);
				}
				tmp.push(sql);
				i++;
				if (i < len && sql.trim() !== "") {
					tmp.push(" ");
				}
				continue;
			}
			throw new Error("Invalid fragment type");
		}
		return tmp.join("");
	};
}


