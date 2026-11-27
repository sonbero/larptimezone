import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";

const NativeDate = Date;
const nativeNow = Date.now.bind(Date);
const nativeOffset = Date.prototype.getTimezoneOffset;
const NativeDateTimeFormat = Intl.DateTimeFormat;

const UTC_GETTERS = {
    getFullYear: "getUTCFullYear",
    getMonth: "getUTCMonth",
    getDate: "getUTCDate",
    getDay: "getUTCDay",
    getHours: "getUTCHours",
    getMinutes: "getUTCMinutes",
    getSeconds: "getUTCSeconds",
    getMilliseconds: "getUTCMilliseconds",
} as const;

const LOCALE_METHODS = ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"] as const;

const ZONES = [
    "UTC",
    "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Berlin",
    "Europe/Madrid", "Europe/Rome", "Europe/Amsterdam", "Europe/Brussels", "Europe/Vienna",
    "Europe/Zurich", "Europe/Stockholm", "Europe/Oslo", "Europe/Copenhagen", "Europe/Helsinki",
    "Europe/Warsaw", "Europe/Prague", "Europe/Budapest", "Europe/Athens", "Europe/Bucharest",
    "Europe/Kyiv", "Europe/Istanbul", "Europe/Moscow",
    "America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles",
    "America/Anchorage", "America/Toronto", "America/Vancouver", "America/Mexico_City", "America/Bogota",
    "America/Lima", "America/Santiago", "America/Sao_Paulo", "America/Argentina/Buenos_Aires",
    "Asia/Tokyo", "Asia/Seoul", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Singapore", "Asia/Taipei",
    "Asia/Bangkok", "Asia/Jakarta", "Asia/Manila", "Asia/Kolkata", "Asia/Karachi", "Asia/Dubai",
    "Asia/Riyadh", "Asia/Tehran", "Asia/Jerusalem",
    "Africa/Cairo", "Africa/Lagos", "Africa/Johannesburg", "Africa/Nairobi",
    "Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Perth",
    "Australia/Adelaide", "Pacific/Auckland", "Pacific/Honolulu",
];

const settings = definePluginSettings({
    timeZone: {
        type: OptionType.SELECT,
        description: "The timezone every timestamp is shown in.",
        default: "",
        options: [
            { label: "System (real timezone)", value: "" },
            { label: "Custom…", value: "custom" },
            ...ZONES.map(zone => ({ label: zone, value: zone })),
        ],
    },
    customTimeZone: {
        type: OptionType.STRING,
        description: "IANA timezone used by the Custom option.",
        placeholder: "Asia/Tokyo",
        default: "",
        hidden: () => settings.store.timeZone !== "custom",
        isValid(value: string) {
            if (!value.trim()) return true;
            try {
                new NativeDateTimeFormat("en-US", { timeZone: value.trim() });
                return true;
            } catch {
                return "Not a valid IANA timezone.";
            }
        },
    },
    daysAhead: {
        type: OptionType.SELECT,
        description: "Show timestamps as if it were this many days later, so today reads as Tomorrow.",
        default: 0,
        options: [
            { label: "Off", value: 0 },
            { label: "Tomorrow (+1 day)", value: 1 },
            { label: "In 2 days", value: 2 },
            { label: "In 3 days", value: 3 },
            { label: "Next week (+7 days)", value: 7 },
            { label: "Custom…", value: -1 },
        ],
    },
    customDaysAhead: {
        type: OptionType.NUMBER,
        description: "Days ahead used by the Custom option.",
        default: 1,
        min: -3650,
        max: 3650,
        hidden: () => settings.store.daysAhead !== -1,
    },
    hideTimeZoneName: {
        type: OptionType.BOOLEAN,
        description: "Strip timezone names and offsets from formatted dates.",
        default: true,
    },
});

const zoneOffsets = new Map<string, number>();
let resolvedZone: string | null = null;
let lastSelection: string | undefined;

function selectedZone(): string | null {
    const value = settings.store.timeZone;
    const raw = (value === "custom" ? settings.store.customTimeZone : value)?.trim() ?? "";

    if (raw !== lastSelection) {
        lastSelection = raw;
        resolvedZone = null;
        zoneOffsets.clear();

        if (raw) {
            try {
                new NativeDateTimeFormat("en-US", { timeZone: raw });
                resolvedZone = raw;
            } catch {
                resolvedZone = null;
            }
        }
    }

    return resolvedZone;
}

function shiftMs(): number {
    const days = settings.store.daysAhead === -1 ? settings.store.customDaysAhead : settings.store.daysAhead;
    const value = Number(days);
    return Number.isFinite(value) ? value * 86400000 : 0;
}

function offsetMinutes(ts: number): number {
    const zone = selectedZone();
    if (!zone) return -nativeOffset.call(new NativeDate(ts));

    const key = `${zone}:${Math.floor(ts / 60000)}`;
    const cached = zoneOffsets.get(key);
    if (cached !== undefined) return cached;

    const parts = new NativeDateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    }).formatToParts(new NativeDate(ts));

    const values: Record<string, string> = {};
    for (const part of parts) {
        if (part.type !== "literal") values[part.type] = part.value;
    }

    const asUtc = NativeDate.UTC(
        Number(values.year),
        Number(values.month) - 1,
        Number(values.day),
        Number(values.hour) % 24,
        Number(values.minute),
        Number(values.second),
    );
    const offset = Math.round((asUtc - Math.floor(ts / 1000) * 1000) / 60000);

    if (zoneOffsets.size > 500) zoneOffsets.clear();
    zoneOffsets.set(key, offset);
    return offset;
}

function wallClock(ts: number): Date {
    return new NativeDate(ts + offsetMinutes(ts) * 60000);
}

function withOptions(options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions | undefined {
    const zone = selectedZone();
    let next = options;

    if (zone && !next?.timeZone) next = { ...next, timeZone: zone };

    if (settings.store.hideTimeZoneName && next?.timeZoneName) {
        next = { ...next };
        delete next.timeZoneName;
    }

    return next;
}

const savedGetters = new Map<string, any>();
let gettersPatched = false;

function patchGetters() {
    if (gettersPatched) return;
    gettersPatched = true;

    for (const [name, utc] of Object.entries(UTC_GETTERS)) {
        const original = (NativeDate.prototype as any)[name];
        savedGetters.set(name, original);

        (NativeDate.prototype as any)[name] = function (this: Date) {
            const time = this.getTime();
            if (!selectedZone() || Number.isNaN(time)) return original.call(this);
            return (NativeDate.prototype as any)[utc].call(wallClock(time));
        };
    }

    savedGetters.set("getTimezoneOffset", nativeOffset);
    NativeDate.prototype.getTimezoneOffset = function (this: Date) {
        const time = this.getTime();
        return selectedZone() && !Number.isNaN(time) ? -offsetMinutes(time) : nativeOffset.call(this);
    };

    for (const name of LOCALE_METHODS) {
        const original = (NativeDate.prototype as any)[name];
        savedGetters.set(name, original);

        (NativeDate.prototype as any)[name] = function (this: Date, locales?: any, options?: Intl.DateTimeFormatOptions) {
            return original.call(this, locales, withOptions(options));
        };
    }
}

function unpatchGetters() {
    if (!gettersPatched) return;
    gettersPatched = false;

    for (const [name, original] of savedGetters) {
        (NativeDate.prototype as any)[name] = original;
    }
    savedGetters.clear();
}

let perInstance = new WeakMap<Intl.DateTimeFormat, Map<string, Intl.DateTimeFormat>>();
let intlPatched = false;

function formatterFor(native: Intl.DateTimeFormat, locales: any, options?: Intl.DateTimeFormatOptions) {
    const key = `${selectedZone() ?? ""}|${settings.store.hideTimeZoneName ? 1 : 0}`;
    let variants = perInstance.get(native);
    if (!variants) {
        variants = new Map();
        perInstance.set(native, variants);
    }

    let formatter = variants.get(key);
    if (!formatter) {
        formatter = new NativeDateTimeFormat(locales, withOptions(options));
        variants.set(key, formatter);
    }
    return formatter;
}

function wrapFormatter(native: Intl.DateTimeFormat, locales: any, options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const resolve = () => formatterFor(native, locales, options);

    return new Proxy(native, {
        get(target, prop) {
            switch (prop) {
                case "format":
                    return (value?: any) => resolve().format(value);
                case "formatToParts":
                    return (value?: any) => resolve().formatToParts(value);
                case "formatRange":
                    return (start: any, end: any) => (resolve() as any).formatRange(start, end);
                case "formatRangeToParts":
                    return (start: any, end: any) => (resolve() as any).formatRangeToParts(start, end);
                case "resolvedOptions":
                    return () => resolve().resolvedOptions();
                default: {
                    const value = Reflect.get(target, prop, target);
                    return typeof value === "function" ? value.bind(target) : value;
                }
            }
        },
    }) as Intl.DateTimeFormat;
}

function patchIntl() {
    if (intlPatched) return;
    intlPatched = true;

    (Intl as any).DateTimeFormat = new Proxy(NativeDateTimeFormat, {
        construct(target, args) {
            const [locales, options] = args as [any, Intl.DateTimeFormatOptions?];
            return wrapFormatter(new NativeDateTimeFormat(locales, withOptions(options)), locales, options);
        },
        apply(target, thisArg, args) {
            const [locales, options] = args as [any, Intl.DateTimeFormatOptions?];
            return wrapFormatter(new NativeDateTimeFormat(locales, withOptions(options)), locales, options);
        },
    });
}

function unpatchIntl() {
    if (!intlPatched) return;
    intlPatched = false;
    (Intl as any).DateTimeFormat = NativeDateTimeFormat;
    perInstance = new WeakMap();
}

let datePatched = false;

function patchDate() {
    if (datePatched) return;
    datePatched = true;

    NativeDate.now = () => nativeNow() - shiftMs();

    (globalThis as any).Date = new Proxy(NativeDate, {
        construct(target, args, newTarget) {
            if (args.length === 0) {
                return Reflect.construct(target, [nativeNow() - shiftMs()], newTarget);
            }

            if (args.length > 1 && selectedZone()) {
                const [year, month, day = 1, hour = 0, minute = 0, second = 0, ms = 0] = args as number[];
                const utc = NativeDate.UTC(year, month, day, hour, minute, second, ms);
                return Reflect.construct(target, [utc - offsetMinutes(utc) * 60000], newTarget);
            }

            return Reflect.construct(target, args, newTarget);
        },
        apply() {
            return new NativeDate(nativeNow() - shiftMs()).toString();
        },
    });
}

function unpatchDate() {
    if (!datePatched) return;
    datePatched = false;
    (globalThis as any).Date = NativeDate;
    NativeDate.now = nativeNow;
}

export default definePlugin({
    name: "LarpTimezone",
    description: "Keep your real timezone out of Discord timestamps and screenshots with a timezone you choose.",
    authors: [{ name: "sonbero", id: 0n }],
    tags: ["Privacy", "Utility"],
    searchTerms: ["timezone", "time zone", "clock", "larp", "timestamp", "future"],

    settings,

    patches: [{
        find: "createDateFormatter",
        replacement: {
            match: /getDiscordUtils\(\)\?\.createDateFormatter\?\.\([^)]*\)/,
            replace: "null",
        },
    }],

    start() {
        patchGetters();
        patchIntl();
        patchDate();
    },

    stop() {
        unpatchDate();
        unpatchIntl();
        unpatchGetters();
        zoneOffsets.clear();
        resolvedZone = null;
        lastSelection = undefined;
    },
});
