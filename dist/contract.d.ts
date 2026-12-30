import { type MessageData, type Problem, SessionId, type Static, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
/** Secret update action submitted via settings mutations: keep existing, clear, or replace. */
export declare const SecretUpdate: import("@earendil-works/pi-roam/v1").Schema<{
    kind: "keep";
} | {
    kind: "clear";
} | {
    kind: "set";
    value: string;
}>;
export type SecretUpdate = Static<typeof SecretUpdate>;
/** Opaque reference to a secret stored in Pi Roam's Secrets vault (never plaintext). */
export declare const VaultTokenRef: import("@earendil-works/pi-roam/v1").Schema<{
    thing: ThingId;
    token: string;
}>;
export type VaultTokenRef = Static<typeof VaultTokenRef>;
/** Local Unix-socket relay target issued to authorized server or worker holders. */
export declare const RelayTarget: import("@earendil-works/pi-roam/v1").Schema<{
    socket: string;
    ticket: string;
}>;
export type RelayTarget = Static<typeof RelayTarget>;
/** Principal holding a ticketed local relay channel to a machine. */
export declare const ChannelHolder: import("@earendil-works/pi-roam/v1").Schema<{
    kind: "server";
} | {
    kind: "agent";
    workspace: WorkspaceId;
    session: SessionId;
}>;
export type ChannelHolder = Static<typeof ChannelHolder>;
/** Error carrying a structured user-facing `MessageData` problem alongside log details. */
export declare class PluginProblemError extends Error {
    readonly problem: Problem;
    constructor(message: MessageData, details: string);
}
/** Constructs a `PluginProblemError` with a structured message and diagnostic details. */
export declare function pluginProblemError(message: MessageData, details: string): PluginProblemError;
/** Extracts a structured `Problem` from an unknown error, falling back to `fallback`. */
export declare function problemOf(error: unknown, fallback: MessageData, maxDetailsLength?: number): Problem;
/** Redacts every occurrence of a secret token from diagnostic text before logging or display. */
export declare function redactSecret(text: string, secret: string): string;
/** Extracts the lowercase hostname from a `Host` header, rejecting multi-value or control chars. */
export declare function hostnameOf(hostHeader: string | null): string;
/** Returns a shallow copy of `record` omitting properties whose value is `undefined`. */
export declare function omitUndefined<T extends Record<string, unknown>>(record: T): Partial<T>;
