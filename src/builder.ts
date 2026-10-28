import type { IDDLColOpts } from "./ddl.js";

export class OptsBuild<T extends Record<string, any>> {
    protected opts: Record<string, any>;

    constructor(init?: T) {
        this.opts = { ...init };
    }

    set<K extends keyof T & string>(key: K, value: T[K]): this {
        this.opts[key] = value;
        return this;
    }

    finish(): T {
        return this.opts as T;
    }
}

export class ColOptsBuilder<E extends Record<string, any>> extends OptsBuild<IDDLColOpts> {
    ext<K extends keyof E & string>(key: K, value: E[K]): this {
        if (!this.opts.extra) this.opts.extra = {};
        this.opts.extra[key] = value;
        return this;
    }
}