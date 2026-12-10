import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { PostgreSQLDialect } from "../ddl.postgresql.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, pushwith, register } from "./common.js";
import { coltosql, pushdefault, quotetablename } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof PostgreSQLDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof PostgreSQLDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof PostgreSQLDialect.indexopts>[0]>;
const driver = DDLDriverMap.get("postgres")!;

function oncol(ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;

	if (ext?.storage) {
		items.push(mksqlfrag(`STORAGE ${ext.storage}`));
	}

	if (ext?.compression) {
		items.push(mksqlfrag(`COMPRESSION ${ext.compression}`));
	}

	if (ext?.collate) {
		items.push(mksqlfrag(`COLLATE ${ext.collate}`));
	}

	if (opts.nullable) {
	} else {
		items.push(mksqlfrag(`NOT NULL`));
		if (ext?.notNullInherit === false) {
			items.push(mksqlfrag(`NO INHERIT`));
		}
	}

	if (ext?.check) {
		items.push(mksqlfrag(`CHECK(`));
		items.push(...ext.check.frags);
		items.push(mksqlfrag(`)`));
		if (ext.check.inherit === false) {
			items.push(mksqlfrag(`NO INHERIT`));
		}
	}

	pushdefault(items, opts);

	if (ext?.as) {
		items.push(mksqlfrag(`GENERATED ALWAYS AS (`));
		items.push(...ext.as.frags);
		items.push(mksqlfrag(`)`));
		if (ext.as.kind) {
			items.push(mksqlfrag(ext.as.kind));
		}
	}

	if (opts?.unique) {
		items.push(mksqlfrag(`UNIQUE`));
	}
}

function applyautoincr(col: IDDLCol): IDDLCol {
	if (!col.opts?.autoincr) return col;
	if (typeof col.sqltype !== "string") return col;

	const sqltype = col.sqltype.toLowerCase().trim();
	if (["bigserial", "serial", "smallserial"].includes(sqltype)) return col;

	let serialtype = "";
	switch (sqltype) {
		case "bigint": {
			serialtype = "bigserial";
			break;
		}
		case "integer": {
			serialtype = "serial";
			break;
		}
		case "smallint": {
			serialtype = "smallserial";
			break;
		}
		default: {
			throw new Error(
				`sqlddl.postgresql: type ${col.sqltype} is not supported for autoincr, please use integer, smallint, bigint; col: ${col.name}`,
			);
		}
	}
	if (col.opts?.default) {
		delete col.opts.default;
	}
	return {
		...col,
		sqltype: serialtype,
	};
}

register("postgres", (ctx, db) => {
	return {
		mktable(table) {
			const tablename = quotetablename(driver, `${table.schema}.${table.name}`);

			return {
				addcol(col) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(tablename));
					items.push(mksqlfrag(`ADD COLUMN`));
					coltosql(ctx, driver, items, applyautoincr(col), oncol);
					return items;
				},
				modcoltype(col, sqltype) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(tablename));
					items.push(mksqlfrag(`ALTER COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", col)));
					items.push(mksqlfrag(`SET DATA TYPE ${sqltype}`));
					return items;
				},
				renamecol(from, to) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(tablename));
					items.push(mksqlfrag(`RENAME COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", from)));
					items.push(mksqlfrag(`TO`));
					items.push(mksqlfrag(driver.quote!("id", to)));
					return items;
				},
				dropcol(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(tablename));
					items.push(mksqlfrag(`DROP COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					return items;
				},
				addindex(name, cols, opts: IIndexExtOpts | undefined) {
					const items = new Fragments();
					items.push(mksqlfrag(`CREATE`));
					if (opts?.unique) {
						items.push(mksqlfrag(`UNIQUE`));
					}
					items.push(mksqlfrag(`INDEX`));
					if (opts?.concurrently) {
						items.push(mksqlfrag(`CONCURRENTLY`));
					}
					if (opts?.ifNotExists) {
						items.push(mksqlfrag(`IF NOT EXISTS`));
					}
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(tablename));
					if (opts?.using) {
						items.push(mksqlfrag(`USING ${opts.using}`));
					}
					items.push(
						mksqlfrag(`(${cols.map((col) => driver.quote!("id", col)).join(", ")})`),
					);
					if (opts?.nullsDistinct != null) {
						items.push(
							mksqlfrag(
								opts?.nullsDistinct ? `NULLS DISTINCT` : `NULLS NOT DISTINCT`,
							),
						);
					}
					if (opts?.with) {
						pushwith(ctx, items, opts.with);
					}
					if (opts?.tablespace) {
						items.push(mksqlfrag(`TABLESPACE ${opts.tablespace}`));
					}
					if (opts?.where) {
						items.push(mksqlfrag(`WHERE`));
						items.push(...opts.where);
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
			if (opts?.scope) {
				items.push(mksqlfrag(opts.scope));
			}
			if (opts?.temp) {
				items.push(mksqlfrag(`TEMPORARY`));
			}
			if (opts?.unlogged) {
				items.push(mksqlfrag(`UNLOGGED`));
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
					coltosql(ctx, driver, items, applyautoincr(col), oncol);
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
					items.push(...opts.check.frags);
					items.push(mksqlfrag(`)`));
					if (opts.check.inherit === false) {
						items.push(mksqlfrag(`NO INHERIT`));
					}
				});
			}

			execdefines(items, defines);
			items.push(mksqlfrag(`)`));

			if (opts?.inherits && opts.inherits.length > 0) {
				items.push(
					mksqlfrag(
						`INHERITS (${opts.inherits.map((v: string) => quotetablename(driver, v)).join(", ")})`,
					),
				);
			}

			if (opts?.using) {
				items.push(mksqlfrag(`USING ${opts.using}`));
			}

			if (opts?.with) {
				pushwith(ctx, items, opts.with);
			}

			if (opts?.onCommit) {
				items.push(mksqlfrag(`ON COMMIT ${opts.onCommit}`));
			}

			if (opts?.tableSpace) {
				items.push(mksqlfrag(`TABLESPACE ${opts.tableSpace}`));
			}

			return items;
		},
	};
});




