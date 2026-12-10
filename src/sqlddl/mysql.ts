import type { DBContext } from "../types.js";
import type { IDDLCol } from "../ddl.js";
import type { MysqlDialect } from "../ddl.mysql.js";
import { Fragments, Frags, mksqlfrag } from "../frag.js";
import { rawsql } from "../types.js";
import { DDLDriverMap } from "./drivers.js";
import { execdefines, register } from "./common.js";
import { coltosql, pushdefault } from "./common.js";

type ITableExtOpts = NonNullable<Parameters<typeof MysqlDialect.tableopts>[0]>;
type IColExtOpts = NonNullable<Parameters<typeof MysqlDialect.colopts>[1]>;
type IIndexExtOpts = NonNullable<Parameters<typeof MysqlDialect.indexopts>[0]>;

const driver = DDLDriverMap.get("mysql")!;

function oncol(ctx: DBContext, items: Fragments, opts: NonNullable<IDDLCol["opts"]>) {
	const ext = opts.extra as IColExtOpts | undefined;

	if (ext?.as) {
		items.push(mksqlfrag(`GENERATED ALWAYS AS (`));
		items.push(...ext.as);
		items.push(mksqlfrag(`)`));
	}

	if (opts.nullable) {
	} else {
		items.push(mksqlfrag(`NOT NULL`));
	}

	pushdefault(items, opts);

	if (ext?.invisible) {
		items.push(mksqlfrag(`INVISIBLE`));
	}

	if (opts.autoincr) {
		items.push(mksqlfrag(`AUTO_INCREMENT`));
	}

	if (opts.unique) {
		items.push(mksqlfrag(`UNIQUE`));
	}

	if (opts.comment) {
		items.push(...rawsql`COMMENT ${mksqlfrag(opts.comment, "stringliteral")}`);
	}

	if (ext?.collate) {
		items.push(mksqlfrag(`COLLATE ${ext.collate}`));
	}

	if (ext?.columnFormat) {
		items.push(mksqlfrag(`COLUMN_FORMAT ${ext.columnFormat}`));
	}

	if (ext?.engineAttribute) {
		items.push(...rawsql`ENGINE_ATTRIBUTE ${mksqlfrag(ext.engineAttribute, "stringliteral")}`);
	}

	if (ext?.secondaryEngineAttribute) {
		items.push(
			...rawsql`SECONDARY_ENGINE_ATTRIBUTE ${mksqlfrag(ext.secondaryEngineAttribute, "stringliteral")}`,
		);
	}

	if (ext?.storage) {
		items.push(mksqlfrag(`STORAGE ${ext.storage}`));
	}

	if (ext?.check) {
		items.push(mksqlfrag(`CHECK(`));
		items.push(...ext.check.frags);
		items.push(mksqlfrag(`)`));
		if (ext?.check?.enforced != null) {
			items.push(mksqlfrag(ext?.check?.enforced ? "ENFORCED" : "NOT ENFORCED"));
		}
	}
}

register("mysql", (ctx, db) => {
	return {
		mktable(table) {
			return {
				addcol(col) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(driver.quote!("id", table.name)));
					items.push(mksqlfrag(`ADD COLUMN`));
					coltosql(ctx, driver, items, col, oncol);
					return items;
				},
				modcoltype(col, sqltype) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(driver.quote!("id", table.name)));
					items.push(mksqlfrag(`MODIFY COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", col)));
					items.push(mksqlfrag(sqltype));
					return items;
				},
				renamecol(from, to) {
					const items = new Fragments();
					items.push(mksqlfrag(`ALTER TABLE`));
					items.push(mksqlfrag(driver.quote!("id", table.name)));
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
					items.push(mksqlfrag(driver.quote!("id", table.name)));
					items.push(mksqlfrag(`DROP COLUMN`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					return items;
				},
				addindex(name, cols, opts: IIndexExtOpts | undefined) {
					const items = new Fragments();
					items.push(mksqlfrag(`CREATE`));
					if (opts?.kind) {
						items.push(mksqlfrag(opts.kind));
					}
					items.push(mksqlfrag(`INDEX`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(driver.quote!("id", table.name)));
					items.push(mksqlfrag(`(`));
					const len = cols.length;
					let i = 0;
					for (const col of cols) {
						items.push(mksqlfrag(driver.quote!("id", col)));
						i++;
						if (i < len) {
							items.push(mksqlfrag(`,`));
						}
					}
					items.push(mksqlfrag(`)`));

					if (opts?.keyBlockSize != null) {
						items.push(mksqlfrag(`KEY_BLOCK_SIZE =`));
						writeValue(items, opts.keyBlockSize);
					}

					if (opts?.type) {
						items.push(mksqlfrag(`USING ${opts.type}`));
					}

					if (opts?.parser) {
						items.push(mksqlfrag(`WITH PARSER = ${opts.parser}`));
					}

					if (opts?.comment) {
						items.push(
							...rawsql`COMMENT = ${mksqlfrag(opts.comment, "stringliteral")}`,
						);
					}

					if (opts?.invisible) {
						items.push(mksqlfrag(`INVISIBLE`));
					}

					if (opts?.engineAttribute) {
						items.push(
							...rawsql`ENGINE_ATTRIBUTE = ${mksqlfrag(opts.engineAttribute, "stringliteral")}`,
						);
					}

					if (opts?.secondaryEngineAttribute) {
						items.push(
							...rawsql`SECONDARY_ENGINE_ATTRIBUTE = ${mksqlfrag(opts.secondaryEngineAttribute, "stringliteral")}`,
						);
					}

					if (opts?.algorithm) {
						items.push(mksqlfrag(`ALGORITHM = ${opts.algorithm}`));
					}

					if (opts?.lock) {
						items.push(mksqlfrag(`LOCK = ${opts.lock}`));
					}

					return items;
				},
				dropindex(name) {
					const items = new Fragments();
					items.push(mksqlfrag(`DROP INDEX`));
					items.push(mksqlfrag(driver.quote!("id", name)));
					items.push(mksqlfrag(`ON`));
					items.push(mksqlfrag(driver.quote!("id", table.name)));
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
			items.push(mksqlfrag(driver.quote!("id", name)));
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
					items.push(...opts.check.frags);
					items.push(mksqlfrag(`)`));
					if (opts.check.enforced != null) {
						items.push(mksqlfrag(opts.check.enforced ? `ENFORCED` : `NOT ENFORCED`));
					}
				});
			}

			execdefines(items, defines);

			items.push(mksqlfrag(`)`));

			if (opts?.autoExtendSize != null) {
				items.push(mksqlfrag(`AUTOEXTEND_SIZE =`));
				writeValue(items, opts.autoExtendSize);
			}

			if (opts?.autoIncrement != null) {
				items.push(mksqlfrag(`AUTO_INCREMENT =`));
				writeValue(items, opts.autoIncrement);
			}

			if (opts?.avgRowLength != null) {
				items.push(mksqlfrag(`AVG_ROW_LENGTH =`));
				writeValue(items, opts.avgRowLength);
			}

			if (opts?.characterSet) {
				items.push(mksqlfrag(`CHARACTER SET = ${opts.characterSet}`));
			}

			if (opts?.checkSum) {
				items.push(mksqlfrag(`CHECKSUM = 1`));
			}

			if (opts?.collate) {
				items.push(mksqlfrag(`COLLATE = ${opts.collate}`));
			}

			if (opts?.comment) {
				items.push(...rawsql`COMMENT = ${mksqlfrag(opts.comment, "stringliteral")}`);
			}

			if (opts?.compression) {
				items.push(mksqlfrag(`COMPRESSION = '${opts.compression}'`));
			}

			if (opts?.dataDirectory) {
				items.push(
					...rawsql`DATA_DIRECTORY = ${mksqlfrag(opts.dataDirectory, "stringliteral")}`,
				);
			}

			if (opts?.indexDirectory) {
				items.push(
					...rawsql`INDEX_DIRECTORY = ${mksqlfrag(opts.indexDirectory, "stringliteral")}`,
				);
			}

			if (opts?.delayKeyWrite) {
				items.push(mksqlfrag(`DELAY_KEY_WRITE = 1`));
			}

			if (opts?.encryption != null) {
				items.push(mksqlfrag(`ENCRYPTION = '${opts.encryption ? "Y" : "N"}'`));
			}

			if (opts?.engine) {
				items.push(mksqlfrag(`ENGINE = ${opts.engine}`));
			}

			if (opts?.engineAttribute) {
				items.push(
					...rawsql`ENGINE_ATTRIBUTE = ${mksqlfrag(opts.engineAttribute, "stringliteral")}`,
				);
			}

			if (opts?.insertMethod) {
				items.push(mksqlfrag(`INSERT_METHOD = ${opts.insertMethod}`));
			}

			if (opts?.keyBlockSize != null) {
				items.push(mksqlfrag(`KEY_BLOCK_SIZE =`));
				writeValue(items, opts.keyBlockSize);
			}

			if (opts?.maxRows != null) {
				items.push(mksqlfrag(`MAX_ROWS =`));
				writeValue(items, opts.maxRows);
			}

			if (opts?.minRows != null) {
				items.push(mksqlfrag(`MIN_ROWS =`));
				writeValue(items, opts.minRows);
			}

			if (opts?.packKeys != null) {
				items.push(mksqlfrag(`PACK_KEYS = ${opts.packKeys ? 1 : 0}`));
			}

			if (opts?.password) {
				items.push(...rawsql`PASSWORD = ${mksqlfrag(opts.password, "stringliteral")}`);
			}

			if (opts?.rowFormat) {
				items.push(mksqlfrag(`ROW_FORMAT = ${opts.rowFormat}`));
			}

			if (opts?.secondaryEngineAttribute) {
				items.push(
					...rawsql`SECONDARY_ENGINE_ATTRIBUTE = ${mksqlfrag(opts.secondaryEngineAttribute, "stringliteral")}`,
				);
			}

			if (opts?.statsAutoRecalc != null) {
				items.push(mksqlfrag(`STATS_AUTO_RECALC = ${opts.statsAutoRecalc ? 1 : 0}`));
			}

			if (opts?.statsPersistent != null) {
				items.push(mksqlfrag(`STATS_PERSISTENT = ${opts.statsPersistent ? 1 : 0}`));
			}

			if (opts?.statsSamplePages != null) {
				items.push(mksqlfrag(`STATS_SAMPLE_PAGES =`));
				writeValue(items, opts.statsSamplePages);
			}

			if (opts?.union && opts.union.length > 0) {
				items.push(
					mksqlfrag(
						`UNION = (${opts.union.map((v) => driver.quote!("id", v)).join(",")})`,
					),
				);
			}

			if (opts?.tablespace) {
				items.push(
					mksqlfrag(
						`TABLESPACE ${driver.quote!("id", opts.tablespace.name)} STORAGE ${opts.tablespace.kind}`,
					),
				);
			}
			return items;
		},
	};
});

function writeValue(items: Fragments, val: number | Fragments) {
	if (val instanceof Fragments) {
		items.push(Frags.parenthesis.left);
		items.push(...val);
		items.push(Frags.parenthesis.right);
	} else {
		items.push(mksqlfrag(`${val}`));
	}
}



