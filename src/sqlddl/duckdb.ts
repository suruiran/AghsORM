import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { DuckdbDialect } from "../ddl.duckdb.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, pushwith, register } from "./common.js";
import { coltosql, pushdefault, quotetablename } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof DuckdbDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof DuckdbDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof DuckdbDialect.indexopts>[0]>;
const driver = DDLDriverMap.get("duckdb")!;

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
	pushdefault(items, opts);
	if (ext?.collate) {
		items.push(mksqlfrag(`COLLATE ${ext.collate}`));
	}
}

register("duckdb", (ctx, db) => {
	return {
		mktable(table) {
			return {
				addcol(col) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`ADD COLUMN`));
					coltosql(ctx, driver, items, col, oncol);
					return items;
				},
				modcoltype(from, sqltype) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`ALTER COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", from)));
					items.push(mksqlfrag(`SET DATA TYPE ${sqltype}`));
					return items;
				},
				renamecol(from, to) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`RENAME COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", from)));
					items.push(mksqlfrag(`TO`));
					items.push(mksqlfrag(driver.quote!("id", to)));
					return items;
				},
				dropcol(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`DROP COLUMN IF EXISTS`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					return items;
				},
				addindex(name, cols, opts?: IIndexExtOpts) {
					const items = new Fragments();
					items.push(mksqlfrag(`CREATE`));
					if (opts?.unique) {
						items.push(mksqlfrag(`UNIQUE`));
					}
					items.push(mksqlfrag(`INDEX`));
					if (opts?.ifNotExists) {
						items.push(mksqlfrag(`IF NOT EXISTS`));
					}
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					if (opts?.using) {
						items.push(mksqlfrag(`USING ${opts.using}`));
					}
					items.push(
						mksqlfrag(`(${cols.map((col) => driver.quote!("id", col)).join(", ")})`),
					);
					if (opts?.with) {
						pushwith(ctx, items, opts.with);
					}
					return items;
				},
				dropindex(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`DROP INDEX IF EXISTS`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					return items;
				},
			};
		},
		addtable(name, cols, opts: ITableExtOpts | undefined) {
			const items = new Fragments();
			items.push(mksqlfrag(`CREATE`));
			if (opts?.temp) {
				items.push(mksqlfrag(`TEMPORARY`));
			}
			items.push(mksqlfrag(`TABLE`));
			if (opts?.ifNotExists) {
				items.push(mksqlfrag(`IF NOT EXISTS`));
			}
			items.push(mksqlfrag(quotetablename(driver, name)));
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

			execdefines(items, defines);
			items.push(mksqlfrag(`)`));
			return items;
		},
	};
});



