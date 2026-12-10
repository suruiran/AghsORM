import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { OracleDialect } from "../ddl.oracle.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, register } from "./common.js";
import { coltosql, pushdefault, quotetablename } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof OracleDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof OracleDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof OracleDialect.indexopts>[0]>;
const driver = DDLDriverMap.get("oracle")!;

function oncol(ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;
	if (ext?.as) {
		items.push(mksqlfrag(`GENERATED ALWAYS AS(`));
		items.push(...ext.as.frag);
		items.push(mksqlfrag(`)`));
		if (ext.as.virtual) {
			items.push(mksqlfrag(`VIRTUAL`));
		}
		return;
	}

	if (ext?.collate) {
		items.push(mksqlfrag(`COLLATE ${ext.collate}`));
	}
	if (ext?.sort) {
		items.push(mksqlfrag(`SORT`));
	}
	if (ext?.invisible != null) {
		items.push(mksqlfrag(ext.invisible ? `INVISIBLE` : "VISIBLE"));
	}
	pushdefault(items, { ...opts, numbool: true });
	if (ext?.encrypt) {
		items.push(mksqlfrag(`ENCRYPT`));
		items.push(...ext.encrypt);
	}
	if (opts.nullable) {
	} else {
		items.push(mksqlfrag(`NOT NULL`));
	}
	if (opts.unique) {
		items.push(mksqlfrag(`UNIQUE`));
	}
	if (ext?.check) {
		items.push(mksqlfrag(`CHECK (`));
		items.push(...ext.check);
		items.push(mksqlfrag(`)`));
	}
}

register("oracle", (ctx, db) => {
	return {
		mktable(table) {
			return {
				addcol(col) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`ADD`));
					coltosql(ctx, driver, items, col, oncol);
					return items;
				},
				modcoltype(col, sqltype) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`MODIFY ( ${driver.quote!("id", col)} ${sqltype} )`));
					return items;
				},
				renamecol(from, to) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(
						mksqlfrag(
							`RENAME COLUMN ${driver.quote!("id", from)} TO ${driver.quote!("id", to)}`,
						),
					);
					return items;
				},
				dropcol(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`DROP COLUMN ${driver.quote!("id", name)}`));
					return items;
				},
				addindex(name, cols, opts?: IIndexExtOpts) {
					const items = new Fragments();
					items.push(mksqlfrag(`CREATE`));
					if (opts?.type) {
						items.push(mksqlfrag(opts.type));
					}
					items.push(mksqlfrag(`INDEX`));
					items.push(mksqlfrag(quotetablename(driver, name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(
						mksqlfrag(`(${cols.map((v) => driver.quote!("id", v)).join(", ")})`),
					);
					if (opts?.usable != null) {
						items.push(mksqlfrag(opts.usable ? "USABLE" : "UNUSABLE"));
					}
					if (opts?.deferred != null) {
						items.push(
							mksqlfrag(`${opts.deferred ? "DEFERRED" : "IMMEDIATE"} INVALIDATION`),
						);
					}
					return items;
				},
				dropindex(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`DROP INDEX`));
					items.push(
						mksqlfrag(
							`${driver.quote!("id", table.schema)}.${driver.quote!("id", name)}`,
						),
					);
					return items;
				},
			};
		},
		addtable(name, cols, opts?: ITableExtOpts) {
			const items = new Fragments();
			items.push(mksqlfrag(`CREATE`));
			if (opts?.temporary) {
				items.push(mksqlfrag(`TEMPORARY`));
			}
			if (opts?.sharded) {
				items.push(mksqlfrag(`SHARDED`));
			}
			if (opts?.duplicated) {
				items.push(mksqlfrag(`DUPLICATED`));
			}
			if (opts?.immutable != null) {
				if (opts.immutable.value) {
					items.push(mksqlfrag(`IMMUTABLE`));
					if (opts.immutable.blockchain) {
						items.push(mksqlfrag(`BLOCKCHAIN`));
					}
				} else {
					items.push(mksqlfrag(`NOT IMMUTABLE`));
				}
			}
			items.push(mksqlfrag(`TABLE`));
			items.push(mksqlfrag(quotetablename(driver, name)));
			if (opts?.sharing) {
				items.push(mksqlfrag(`SHARING = ${opts.sharing}`));
			}

			items.push(mksqlfrag(`(\n`));
			const pks = [] as string[];
			for (const col of cols) {
				if (col.opts?.primary) {
					pks.push(driver.quote!("id", col.name));
				}
			}

			const defines = [] as (() => void)[];
			for (const col of cols) {
				defines.push(() => {
					items.push(mksqlfrag(`\t`));
					coltosql(ctx, driver, items, col, oncol);
				});
			}
			if (pks.length > 0) {
				defines.push(() => {
					items.push(mksqlfrag(`\tPRIMARY KEY (${pks.join(", ")})`));
				});
			}
			if (opts?.check) {
				defines.push(() => {
					if (!opts.check) return;
					items.push(mksqlfrag(`\tCHECK(`));
					items.push(...opts.check);
					items.push(mksqlfrag(`)`));
				});
			}
			if (opts?.period) {
				defines.push(() => {
					if (!opts.period) return;
					items.push(mksqlfrag(`\tPERIOD FOR`));
					items.push(mksqlfrag(driver.quote!("id", opts.period.valid)));
					if (opts.period.start && opts.period.end) {
						items.push(
							mksqlfrag(
								`(${driver.quote!("id", opts.period.start)} , ${driver.quote!("id", opts.period.end)})`,
							),
						);
					}
				});
			}

			execdefines(items, defines);
			items.push(mksqlfrag(`)`));

			if (opts?.collation) {
				items.push(mksqlfrag(`DEFAULT COLLATE ${opts.collation}`));
			}
			if (opts?.properties?.physical) {
				items.push(...opts?.properties?.physical);
			}
			if (opts?.properties?.table) {
				items.push(...opts?.properties?.table);
			}
			if (opts?.memoptimize) {
				if (opts.memoptimize.read) {
					items.push(mksqlfrag(`MEMOPTIMIZE FOR READ`));
				}
				if (opts.memoptimize.write) {
					items.push(mksqlfrag(`MEMOPTIMIZE FOR WRITE`));
				}
			}
			if (opts?.parent) {
				items.push(mksqlfrag(`PARENT ${quotetablename(driver, opts.parent)}`));
			}
			return items;
		},
	};
});



