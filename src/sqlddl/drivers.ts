import { ClickhouseDialect } from "../ddl.clickhouse.js";
import { DuckdbDialect } from "../ddl.duckdb.js";
import { Ibmdb2Dialect } from "../ddl.ibmdb2.js";
import { MssqlDialect } from "../ddl.mssql.js";
import { MysqlDialect } from "../ddl.mysql.js";
import { OracleDialect } from "../ddl.oracle.js";
import { PostgreSQLDialect } from "../ddl.postgresql.js";
import { SqliteDialect } from "../ddl.sqlite.js";
import type { DBContext } from "../types.js";

export type SqlDBKind =
    | "mysql"
    | "postgres"
    | "mssql"
    | "oracle"
    | "ibmdb2"
    | "clickhouse"
    | "sqlite3"
    | "duckdb";

export interface DDLDriverInfo {
    value: SqlDBKind;
    quote: NonNullable<DBContext["quote"]>;
    dialect: unknown;
}

function doquoteid(left: string, right: string, txt: string): string {
    if (txt.includes(right)) {
        txt = txt.replaceAll(right, right + right);
    }
    return `${left}${txt}${right}`;
}

function doquotestring(txt: string): string {
    if (!txt.includes("'")) {
        return `'${txt}'`;
    }
    return `'${txt.replaceAll("'", "''")}'`;
}

function quote(
    kind: SqlDBKind,
    usecase: Parameters<NonNullable<DBContext["quote"]>>[0],
    txt: string,
) {
    if (usecase === "id") {
        switch (kind) {
            case "mysql":
            case "clickhouse": {
                return doquoteid("`", "`", txt);
            }
            case "mssql": {
                return doquoteid("[", "]", txt);
            }
            default: {
                return doquoteid('"', '"', txt);
            }
        }
    }
    return doquotestring(txt);
}

function mkquote(kind: SqlDBKind): NonNullable<DDLDriverInfo["quote"]> {
    return (usecase, txt: string) => quote(kind, usecase, txt);
}

export const DDLDriverMap = new Map<SqlDBKind, DDLDriverInfo>([
    [
        "mysql",
        {
            value: "mysql",
            quote: mkquote("mysql"),
            dialect: MysqlDialect,
        },
    ],
    [
        "postgres",
        {
            value: "postgres",
            quote: mkquote("postgres"),
            dialect: PostgreSQLDialect,
        },
    ],
    [
        "mssql",
        {
            value: "mssql",
            quote: mkquote("mssql"),
            dialect: MssqlDialect,
        },
    ],
    [
        "oracle",
        {
            value: "oracle",
            quote: mkquote("oracle"),
            dialect: OracleDialect,
        },
    ],
    [
        "ibmdb2",
        {
            value: "ibmdb2",
            quote: mkquote("ibmdb2"),
            dialect: Ibmdb2Dialect,
        },
    ],
    [
        "clickhouse",
        {
            value: "clickhouse",
            quote: mkquote("clickhouse"),
            dialect: ClickhouseDialect,
        },
    ],
    [
        "sqlite3",
        {
            value: "sqlite3",
            quote: mkquote("sqlite3"),
            dialect: SqliteDialect,
        },
    ],
    [
        "duckdb",
        {
            value: "duckdb",
            quote: mkquote("duckdb"),
            dialect: DuckdbDialect,
        },
    ],
]);


