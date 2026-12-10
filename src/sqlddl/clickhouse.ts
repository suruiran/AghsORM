import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { ClickhouseDialect } from "../ddl.clickhouse.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, register } from "./common.js";
import { coltosql, pushdefault, quotetablename } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof ClickhouseDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof ClickhouseDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof ClickhouseDialect.indexopts>[0]>;
const driver = DDLDriverMap.get("clickhouse")!;

function oncol(ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;
	pushdefault(items, opts);
	if (ext?.materialized) {
		items.push(mksqlfrag(`MATERIALIZED`));
		items.push(...ext.materialized);
	}
	if (ext?.ephemeral) {
		items.push(mksqlfrag(`EPHEMERAL`));
		items.push(...ext.ephemeral);
	}
	if (ext?.alias) {
		items.push(mksqlfrag(`ALIAS`));
		items.push(...ext.alias);
	}
	if (opts.comment) {
		items.push(mksqlfrag(`COMMENT ${driver.quote!("stringliteral", opts.comment)}`));
	}
	if (ext?.compress) {
		items.push(mksqlfrag(`CODEC(${ext.compress})`));
	}
	if (ext?.ttl) {
		items.push(mksqlfrag(`TTL`));
		items.push(...ext.ttl);
	}
}

register("clickhouse", (ctx, db) => {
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
					items.push(mksqlfrag(`TYPE ${sqltype}`));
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
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`ADD INDEX`));
					if (opts?.ifNotExists) {
						items.push(mksqlfrag(`IF NOT EXISTS`));
					}
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(
						mksqlfrag(`(${cols.map((col) => driver.quote!("id", col)).join(", ")})`),
					);
					if (opts?.type) {
						items.push(mksqlfrag(`TYPE ${opts.type}`));
					}
					if (opts?.granularity) {
						items.push(mksqlfrag(`GRANULARITY ${opts.granularity}`));
					}
					return items;
				},
				dropindex(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(quotetablename(driver, table)));
					items.push(mksqlfrag(`DROP INDEX IF EXISTS`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					return items;
				},
			};
		},
		addtable(name, cols, opts?: ITableExtOpts) {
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
			if (opts?.cluster) {
				items.push(mksqlfrag(`ON CLUSTER ${driver.quote!("id", opts.cluster)}`));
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
					items.push(
						mksqlfrag(`\tCONSTRAINT ${driver.quote!("id", opts.check!.name)} CHECK`),
					);
					items.push(...opts.check!.frags);
				});
			}

			if (opts?.assume) {
				defines.push(() => {
					items.push(
						mksqlfrag(`\tCONSTRAINT ${driver.quote!("id", opts.assume!.name)} ASSUME`),
					);
					items.push(...opts.assume!.frags);
				});
			}

			execdefines(items, defines);
			items.push(mksqlfrag(`)`));

			if (opts?.engine) {
				items.push(mksqlfrag(`ENGINE = ${opts.engine}`));
			}
			if (opts?.orderBy) {
				items.push(mksqlfrag(`\nORDER BY(`));
				items.push(...opts.orderBy);
				items.push(mksqlfrag(`)`));
			}
			if (opts?.comment) {
				items.push(mksqlfrag(`\nCOMMENT ${driver.quote!("stringliteral", opts.comment)}`));
			}
			return items;
		},
	};
});



