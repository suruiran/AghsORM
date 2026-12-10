import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { Ibmdb2Dialect } from "../ddl.ibmdb2.js";
import { Fragments, mksqlfrag } from "../frag.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, register } from "./common.js";
import { coltosql, pushdefault, quotetablename } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof Ibmdb2Dialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof Ibmdb2Dialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof Ibmdb2Dialect.indexopts>[0]>;
const driver = DDLDriverMap.get("ibmdb2")!;

function oncol(ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;
	if (opts?.nullable) {
	} else {
		items.push(mksqlfrag(`NOT NULL`));
	}

	let as = ext?.as;
	if (opts.autoincr && as == null) {
		as = {
			start: 1,
			incr: 1,
		};
	}
	if (as) {
		if ("expr" in as) {
			items.push(mksqlfrag(`GENERATED ALWAYS AS (`));
			items.push(...as.expr);
			items.push(mksqlfrag(`)`));
		} else {
			items.push(mksqlfrag(`GENERATED ALWAYS AS IDENTITY (`));
			if (as.start) {
				items.push(mksqlfrag(`START WITH ${as.start}`));
			}
			if (as.incr) {
				items.push(mksqlfrag(`INCREMENT BY ${as.incr}`));
			}
			if (as.min != null) {
				items.push(mksqlfrag(`MINVALUE ${as.min}`));
			}
			if (as.max != null) {
				items.push(mksqlfrag(`MAXVALUE ${as.max}`));
			}
			if (as.cycle) {
				items.push(mksqlfrag(`CYCLE`));
			}
			if (as.cache != null) {
				items.push(mksqlfrag(`CACHE ${as.cache}`));
			}
			if (as.order != null) {
				items.push(mksqlfrag(as.order ? `ORDER` : "NO ORDER"));
			}
			items.push(mksqlfrag(`)`));
		}
	}
	if (ext?.check) {
		items.push(mksqlfrag(`CHECK (`));
		items.push(...ext.check);
		items.push(mksqlfrag(`)`));
	}
	pushdefault(items, opts);
	if (ext?.fieldproc) {
		items.push(mksqlfrag(`FIELDPROC ${ext.fieldproc}`));
	}
	if (ext?.asSecurityLabel) {
		items.push(mksqlfrag(`AS SECURITY LABEL`));
	}
	if (ext?.implicitlyHidden) {
		items.push(mksqlfrag(`IMPLICITLY HIDDEN`));
	}
	if (ext?.inlineLength) {
		items.push(mksqlfrag(`INLINE LENGTH ${ext.inlineLength}`));
	}
}

register("ibmdb2", (ctx, db) => {
	return {
		mktable(table) {
			return {
				addcol(col) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE ${quotetablename(driver, table)}`));
					items.push(mksqlfrag(`ADD COLUMN`));
					coltosql(ctx, driver, items, col, oncol);
					return items;
				},
				modcoltype(col, sqltype) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE ${quotetablename(driver, table)}`));
					items.push(mksqlfrag(`ALTER COLUMN`));
					items.push(mksqlfrag(`${driver.quote!("id", col)}`));
					items.push(mksqlfrag(`SET DATA TYPE`));
					items.push(mksqlfrag(`${sqltype}`));
					return items;
				},
				renamecol(from, to) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE ${quotetablename(driver, table)}`));
					items.push(mksqlfrag(`RENAME COLUMN`));
					items.push(mksqlfrag(`${driver.quote!("id", from)}`));
					items.push(mksqlfrag(`TO`));
					items.push(mksqlfrag(`${driver.quote!("id", to)}`));
					return items;
				},
				dropcol(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE ${quotetablename(driver, table)}`));
					items.push(mksqlfrag(`DROP COLUMN`));
					items.push(mksqlfrag(`${driver.quote!("id", name)}`));
					return items;
				},
				addindex(name, cols, opts: IIndexExtOpts | undefined) {
					const items = new Fragments();
					items.push(mksqlfrag(`CREATE`));
					if (opts?.unique) {
						items.push(mksqlfrag(`UNIQUE`));
					}
					items.push(mksqlfrag(`INDEX ${driver.quote!("id", name)}`));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(`${quotetablename(driver, table)}`));
					items.push(
						mksqlfrag(`(${cols.map((col) => driver.quote!("id", col)).join(", ")})`),
					);
					if (opts?.include) {
						items.push(mksqlfrag(`INCLUDE`));
						items.push(
							mksqlfrag(
								`(${opts.include.map((col) => driver.quote!("id", col)).join(", ")})`,
							),
						);
					}
					if (opts?.cluster != null) {
						items.push(mksqlfrag(opts.cluster ? `CLUSTER` : `NOT CLUSTER`));
					}
					if (opts?.partitioned) {
						items.push(mksqlfrag(`PARTITIONED`));
					}
					if (opts?.padded != null) {
						items.push(mksqlfrag(opts.padded ? `PADDED` : `NOT PADDED`));
					}
					if (opts?.define != null) {
						items.push(mksqlfrag(opts.define ? `DEFINE YES` : `DEFINE NO`));
					}
					if (opts?.compress != null) {
						items.push(mksqlfrag(opts.compress ? `COMPRESS YES` : `COMPRESS NO`));
					}
					if (opts?.includeNull != null) {
						items.push(
							mksqlfrag(opts.includeNull ? `INCLUDE NULL KEYS` : `EXCLUDE NULL KEYS`),
						);
					}
					return items;
				},
				dropindex(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`DROP INDEX ${driver.quote!("id", name)}`));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(`${quotetablename(driver, table)}`));
					return items;
				},
			};
		},
		addtable(name, cols, opts: ITableExtOpts | undefined) {
			const items = new Fragments();
			items.push(mksqlfrag(`CREATE TABLE ${quotetablename(driver, name)}`));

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

			if (opts?.period) {
				defines.push(() => {
					if (!opts.period) return;
					items.push(mksqlfrag(`\tPERIOD`));
					items.push(mksqlfrag(opts.period.kind));
					items.push(
						mksqlfrag(
							`( ${driver.quote!("id", opts.period.start)}, ${driver.quote!("id", opts.period.end)}`,
						),
					);
					if (opts.period.kind === "BUSINESS_TIME" && opts.period.inclusive != null) {
						items.push(mksqlfrag(opts.period.inclusive ? `INCLUSIVE` : "EXCLUSIVE"));
					}
					items.push(mksqlfrag(`)`));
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

			if (opts?.in) {
				items.push(mksqlfrag(`IN`));
				if ("accelerator" in opts.in) {
					items.push(mksqlfrag(`ACCELERATOR`));
					items.push(mksqlfrag(`${driver.quote!("id", opts.in.accelerator)}`));
				} else if ("tablespace" in opts.in) {
					if (opts.in.database) {
						items.push(mksqlfrag(driver.quote!("id", opts.in.database)));
						items.push(mksqlfrag(`.`));
					}
					items.push(mksqlfrag(driver.quote!("id", opts.in.tablespace)));
				} else {
					items.push(mksqlfrag(`DATABASE`));
					items.push(mksqlfrag(`${driver.quote!("id", opts.in.database)}`));
				}
			}

			if (opts?.editproc) {
				items.push(mksqlfrag(`EDITPROC ${opts.editproc.name}`));
				if (opts.editproc.withRowAttrs != null) {
					items.push(
						mksqlfrag(
							opts.editproc.withRowAttrs
								? `WITH ROW ATTRIBUTES`
								: `WITHOUT ROW ATTRIBUTES`,
						),
					);
				}
			}

			if (opts?.validproc) {
				items.push(mksqlfrag(`VALIDPROC ${opts.validproc}`));
			}

			if (opts?.audit) {
				items.push(mksqlfrag(`AUDIT ${opts.audit}`));
			}

			if (opts?.obid) {
				items.push(mksqlfrag(`OBID ${opts.obid}`));
			}

			if (opts?.dataCapture != null) {
				items.push(mksqlfrag(`DATA CAPTURE ${opts.dataCapture}`));
			}

			if (opts?.withRestrictOnDrop) {
				items.push(mksqlfrag(`WITH RESTRICT ON DROP`));
			}

			if (opts?.volatile) {
				items.push(mksqlfrag(opts?.volatile.enable ? `VOLATILE` : "NOT VOLATILE"));
				if (opts.volatile.cardinality) {
					items.push(mksqlfrag(`CARDINALITY`));
				}
			}

			if (opts?.logged != null) {
				items.push(mksqlfrag(opts?.logged ? `LOGGED` : "NOT LOGGED"));
			}

			if (opts?.compress) {
				items.push(mksqlfrag(`COMPRESS ${opts.compress}`));
			}

			if (opts?.append != null) {
				items.push(mksqlfrag(opts?.append ? `APPEND YES` : "APPEND NO"));
			}

			if (opts?.dssizeInGB) {
				items.push(mksqlfrag(`DSSIZE ${opts.dssizeInGB}G`));
			}

			if (opts?.pageenum) {
				items.push(mksqlfrag(`PAGENUM ${opts.pageenum}`));
			}

			if (opts?.keyLabel) {
				items.push(mksqlfrag(`KEY LABEL ${opts.keyLabel}`));
			}
			return items;
		},
	};
});



