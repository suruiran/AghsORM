import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { MssqlDialect } from "../ddl.mssql.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { rawsql } from "../types.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, pushwith, register } from "./common.js";
import { coltosql, pushdefault, quotetablename } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof MssqlDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof MssqlDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof MssqlDialect.indexopts>[0]>;
const driver = DDLDriverMap.get("mssql")!;

function oncol(ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;
	if (ext?.filestream) {
		items.push(mksqlfrag(`FILESTREAM`));
	}
	if (ext?.collate) {
		items.push(mksqlfrag(`COLLATE ${ext.collate}`));
	}
	if (ext?.sparse) {
		items.push(mksqlfrag(`SPARSE`));
	}
	if (ext?.maskedWith) {
		items.push(
			...rawsql`MASKED WITH (FUNCTION = ${mksqlfrag(ext.maskedWith, "stringliteral")})`,
		);
	}
	pushdefault(items, { ...opts, numbool: true });
	if (opts.autoincr) {
		if (ext?.identity) {
			items.push(mksqlfrag(`IDENTITY (${ext.identity.seed}, ${ext.identity.increment})`));
		} else {
			items.push(mksqlfrag(`IDENTITY`));
		}
	}
	if (opts.nullable) {
	} else {
		items.push(mksqlfrag(`NOT NULL`));
	}
	if (ext?.rowGuidCol) {
		items.push(mksqlfrag(`ROWGUIDCOL`));
	}
	if (ext?.encrypted) {
		items.push(mksqlfrag(`ENCRYPTED WITH (`));
		if (ext.encrypted.key) {
			items.push(...rawsql`KEY = ${mksqlfrag(ext.encrypted.key, "stringliteral")}`);
		}
		if (ext.encrypted.type) {
			if (ext.encrypted.key) {
				items.push(mksqlfrag(`,`));
			}
			items.push(mksqlfrag(`ENCRYPTION_TYPE = ${ext.encrypted.type}`));
		}
		if (ext.encrypted.algorithm) {
			if (ext.encrypted.key || ext.encrypted.type) {
				items.push(mksqlfrag(`,`));
			}
			items.push(
				...rawsql`ALGORITHM = ${mksqlfrag(ext.encrypted.algorithm, "stringliteral")}`,
			);
		}
		items.push(mksqlfrag(`)`));
	}

	if (opts?.unique) {
		items.push(mksqlfrag(`UNIQUE`));
	}

	if (ext?.check) {
		items.push(mksqlfrag(`CHECK (`));
		items.push(...ext.check);
		items.push(mksqlfrag(`)`));
	}
}

register("mssql", (ctx, db) => {
	return {
		mktable(table) {
			const tablename = quotetablename(driver, table);
			return {
				addcol(col) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(tablename));
					items.push(mksqlfrag(`ADD`));
					coltosql(ctx, driver, items, col, oncol);
					return items;
				},
				modcoltype(col, sqltype) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(tablename));
					items.push(mksqlfrag(`ALTER COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", col)));
					items.push(mksqlfrag(sqltype));
					return items;
				},
				renamecol(from, to) {
					const objname = `${table.schema}.${table.name}.${from}`;
					const _sql = `EXEC sp_rename N${driver.quote!("stringliteral", objname)}, N${driver.quote!("stringliteral", to)}, 'COLUMN'`;
					return rawsql`${_sql}`;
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
					if (opts?.clustered != null) {
						items.push(mksqlfrag(opts.clustered ? `CLUSTERED` : `NONCLUSTERED`));
					}
					items.push(mksqlfrag(`INDEX`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(tablename));
					items.push(
						mksqlfrag(`(${cols.map((col) => driver.quote!("id", col)).join(", ")})`),
					);
					if (opts?.include && opts.include.length > 0) {
						items.push(
							mksqlfrag(
								`INCLUDE (${opts.include.map((col) => driver.quote!("id", col)).join(", ")})`,
							),
						);
					}
					if (opts?.where) {
						items.push(mksqlfrag(`WHERE (`));
						items.push(...opts.where);
						items.push(mksqlfrag(`)`));
					}
					if (opts?.with) {
						pushwith(ctx, items, opts.with, { numbool: true });
					}
					return items;
				},
				dropindex(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`DROP INDEX IF EXISTS`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(tablename));
					return items;
				},
			};
		},
		addtable(name, cols, opts: ITableExtOpts | undefined) {
			const items = new Fragments();
			items.push(mksqlfrag(`CREATE TABLE`));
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

			if (opts?.with) {
				pushwith(ctx, items, opts.with, { numbool: true });
			}
			return items;
		},
	};
});



