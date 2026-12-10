import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { SqliteDialect } from "../ddl.sqlite.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { DDLDriverMap } from "./drivers.js";
import { coltosql, execdefines, pushdefault, register } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof SqliteDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof SqliteDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof SqliteDialect.indexopts>[0]>;
const driver = DDLDriverMap.get("sqlite3")!;

function oncol(ctx: DBContext, items: Fragments, wpk: boolean, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;

	if (wpk && opts.primary) {
		items.push(mksqlfrag(`PRIMARY KEY`));
		if (opts?.autoincr) {
			items.push(mksqlfrag(`AUTOINCREMENT`));
		}
	}

	if (opts.nullable) {
	} else {
		items.push(mksqlfrag(`NOT NULL`));
		if (ext?.conflicts?.notnull) {
			items.push(mksqlfrag(`ON CONFLICT ${ext.conflicts.notnull}`));
		}
	}
	if (opts.unique) {
		items.push(mksqlfrag(`UNIQUE`));
		if (ext?.conflicts?.unique) {
			items.push(mksqlfrag(`ON CONFLICT ${ext.conflicts.unique}`));
		}
	}

	pushdefault(items, opts);

	if (ext?.check) {
		items.push(mksqlfrag(`CHECK(`));
		items.push(...ext.check);
		items.push(mksqlfrag(`)`));
	}
	if (ext?.collate) {
		items.push(mksqlfrag(`COLLATE ${ext.collate}`));
	}
	if (ext?.as && ext.as.frags) {
		items.push(mksqlfrag(`GENERATED ALWAYS AS (`));
		items.push(...ext.as.frags);
		items.push(mksqlfrag(`)`));
		if (ext.as.kind) {
			items.push(mksqlfrag(ext.as.kind));
		}
	}
}

register("sqlite3", (ctx, _db) => {
	return {
		mktable: (table) => {
			const tablename = table.name;
			return {
				addcol(col): Fragments {
					const items = new Fragments();
					items.push(
						mksqlfrag(`ALTER TABLE ${driver.quote!("id", tablename)} ADD COLUMN`),
					);
					coltosql(ctx, driver, items, col, (ctx, items, opts) =>
						oncol(ctx, items, false, opts),
					);
					return items;
				},
				modcoltype(): Fragments {
					throw new Error("sqlddl.sqlite3: can not modify column type");
				},
				renamecol(from, to) {
					const items = new Fragments();
					items.push(
						mksqlfrag(
							`ALTER TABLE ${driver.quote!("id", tablename)} RENAME COLUMN ${driver.quote!("id", from)} TO ${driver.quote!("id", to)}`,
						),
					);
					return items;
				},
				dropcol(name): Fragments {
					const items = new Fragments();
					items.push(
						mksqlfrag(
							`ALTER TABLE ${driver.quote!("id", tablename)} DROP COLUMN ${driver.quote!("id", name)}`,
						),
					);
					return items;
				},
				addindex(name, cols, opts: IIndexExtOpts | undefined): Fragments {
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
					items.push(mksqlfrag(driver.quote!("id", tablename)));
					items.push(
						mksqlfrag(`(${cols.map((col) => driver.quote!("id", col)).join(", ")})`),
					);
					return items;
				},
				dropindex(name): Fragments {
					const items = new Fragments();
					items.push(mksqlfrag(`DROP INDEX IF EXISTS ${driver.quote!("id", name)}`));
					return items;
				},
			};
		},
		addtable: (name, cols, opts: ITableExtOpts | undefined) => {
			const items = new Fragments();

			items.push(mksqlfrag(`CREATE`));
			if (opts?.temp) {
				items.push(mksqlfrag(`TEMPORARY`));
			}
			items.push(mksqlfrag(`TABLE`));
			if (opts?.ifNotExists) {
				items.push(mksqlfrag(`IF NOT EXISTS`));
			}
			items.push(mksqlfrag(driver.quote!("id", name)));
			items.push(mksqlfrag(`(\n`));

			const pks = [] as string[];
			let pkincr = false;
			for (const col of cols) {
				if (col.opts?.primary) {
					pks.push(driver.quote!("id", col.name));
					if (col.opts.autoincr) {
						pkincr = true;
					}
				}
			}

			if (pkincr && pks.length !== 1) {
				throw new Error(
					"sqlddl.sqlite3: only support single primary key with autoincrement",
				);
			}

			const defines = [] as (() => void)[];

			// columns
			for (const col of cols) {
				defines.push(() => {
					items.push(mksqlfrag(`\t`));
					coltosql(ctx, driver, items, col, (_, items, opts) =>
						oncol(ctx, items, pkincr, opts),
					);
				});
			}

			// table constraints
			if (!pkincr && pks.length > 0) {
				defines.push(() => {
					items.push(mksqlfrag(`\tPRIMARY KEY (${pks.join(", ")})`));
					if (opts?.primaryConflict) {
						items.push(mksqlfrag(`ON CONFLICT ${opts.primaryConflict}`));
					}
				});
			}

			if (opts?.unique) {
				defines.push(() => {
					items.push(mksqlfrag(`\tUNIQUE(`));
					items.push(
						mksqlfrag(
							`${opts.unique!.cols.map((v) => driver.quote!("id", v)).join(", ")}`,
						),
					);
					items.push(mksqlfrag(`)`));
					if (opts.unique?.conflict) {
						items.push(mksqlfrag(`ON CONFLICT ${opts.unique.conflict}`));
					}
				});
			}

			if (opts?.check) {
				defines.push(() => {
					items.push(mksqlfrag(`\tCHECK(`));
					items.push(...opts.check!);
					items.push(mksqlfrag(`)`));
				});
			}

			execdefines(items, defines);

			items.push(mksqlfrag(`)`));

			// table options
			const tableOptions: string[] = [];
			if (opts?.withoutRowid) tableOptions.push("WITHOUT ROWID");
			if (opts?.strict) tableOptions.push("STRICT");

			if (tableOptions.length > 0) {
				items.push(mksqlfrag(tableOptions.join(", ")));
			}
			return items;
		},
	};
});




