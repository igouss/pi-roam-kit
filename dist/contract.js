import { isChordError, lit, obj, SessionId, str, ThingId, union, WorkspaceId, } from "@earendil-works/pi-roam/v1";
/** Secret update action submitted via settings mutations: keep existing, clear, or replace. */
export const SecretUpdate = union([
    obj({ kind: lit("keep") }),
    obj({ kind: lit("clear") }),
    obj({ kind: lit("set"), value: str({ min: 1, max: 4096 }) }),
]);
/** Opaque reference to a secret stored in Pi Roam's Secrets vault (never plaintext). */
export const VaultTokenRef = obj({
    thing: ThingId,
    token: str(),
});
/** Local Unix-socket relay target issued to authorized server or worker holders. */
export const RelayTarget = obj({
    socket: str(),
    ticket: str(),
});
/** Principal holding a ticketed local relay channel to a machine. */
export const ChannelHolder = union([
    obj({ kind: lit("server") }),
    obj({ kind: lit("agent"), workspace: WorkspaceId, session: SessionId }),
]);
/** Error carrying a structured user-facing `MessageData` problem alongside log details. */
export class PluginProblemError extends Error {
    problem;
    constructor(message, details) {
        super(details.length > 0 ? `${message.key}: ${details}` : message.key);
        this.name = "PluginProblemError";
        this.problem = { message, details };
    }
}
/** Constructs a `PluginProblemError` with a structured message and diagnostic details. */
export function pluginProblemError(message, details) {
    return new PluginProblemError(message, details);
}
/** Extracts a structured `Problem` from an unknown error, falling back to `fallback`. */
export function problemOf(error, fallback, maxDetailsLength = 500) {
    if (error instanceof PluginProblemError) {
        return error.problem;
    }
    const text = error instanceof Error ? error.message : String(error);
    const details = maxDetailsLength > 0 ? text.trim().slice(0, maxDetailsLength) : text.trim();
    const own = isChordError(error)
        ? error.details?.message
        : undefined;
    return { message: own ?? fallback, details };
}
/** Redacts every occurrence of a secret token from diagnostic text before logging or display. */
export function redactSecret(text, secret) {
    if (secret.length === 0) {
        return text;
    }
    return text.split(secret).join("[REDACTED]");
}
const CONTROL_CHARS_PATTERN = /[\p{Cc}\p{Cf}]/u;
/** Extracts the lowercase hostname from a `Host` header, rejecting multi-value or control chars. */
export function hostnameOf(hostHeader) {
    if (hostHeader === null) {
        return "";
    }
    const trimmed = hostHeader.trim();
    if (trimmed.length === 0 || trimmed.includes(",") || CONTROL_CHARS_PATTERN.test(trimmed)) {
        return "";
    }
    if (trimmed.startsWith("[")) {
        const closeIdx = trimmed.indexOf("]");
        if (closeIdx === -1) {
            return "";
        }
        const rest = trimmed.slice(closeIdx + 1);
        if (rest.length > 0 && !/^:\d+$/.test(rest)) {
            return "";
        }
        return trimmed.slice(0, closeIdx + 1).toLowerCase();
    }
    const colonIdx = trimmed.indexOf(":");
    const host = colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx);
    return host.trim().toLowerCase();
}
/** Returns a shallow copy of `record` omitting properties whose value is `undefined`. */
export function omitUndefined(record) {
    const out = {};
    for (const [key, value] of Object.entries(record)) {
        if (value !== undefined) {
            out[key] = value;
        }
    }
    return out;
}
