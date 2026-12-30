import {
  isChordError,
  lit,
  type MessageData,
  obj,
  type Problem,
  SessionId,
  type Static,
  str,
  ThingId,
  union,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";

/** Secret update action submitted via settings mutations: keep existing, clear, or replace. */
export const SecretUpdate = union([
  obj({ kind: lit("keep") }),
  obj({ kind: lit("clear") }),
  obj({ kind: lit("set"), value: str({ min: 1, max: 4096 }) }),
]);
export type SecretUpdate = Static<typeof SecretUpdate>;

/** Opaque reference to a secret stored in Pi Roam's Secrets vault (never plaintext). */
export const VaultTokenRef = obj({
  thing: ThingId,
  token: str(),
});
export type VaultTokenRef = Static<typeof VaultTokenRef>;

/** Local Unix-socket relay target issued to authorized server or worker holders. */
export const RelayTarget = obj({
  socket: str(),
  ticket: str(),
});
export type RelayTarget = Static<typeof RelayTarget>;

/** Principal holding a ticketed local relay channel to a machine. */
export const ChannelHolder = union([
  obj({ kind: lit("server") }),
  obj({ kind: lit("agent"), workspace: WorkspaceId, session: SessionId }),
]);
export type ChannelHolder = Static<typeof ChannelHolder>;

/** Error carrying a structured user-facing `MessageData` problem alongside log details. */
export class PluginProblemError extends Error {
  readonly problem: Problem;

  constructor(message: MessageData, details: string) {
    super(details.length > 0 ? `${message.key}: ${details}` : message.key);
    this.name = "PluginProblemError";
    this.problem = { message, details };
  }
}

/** Constructs a `PluginProblemError` with a structured message and diagnostic details. */
export function pluginProblemError(message: MessageData, details: string): PluginProblemError {
  return new PluginProblemError(message, details);
}

/** Extracts a structured `Problem` from an unknown error, falling back to `fallback`. */
export function problemOf(error: unknown, fallback: MessageData, maxDetailsLength = 500): Problem {
  if (error instanceof PluginProblemError) {
    return error.problem;
  }
  const text = error instanceof Error ? error.message : String(error);
  const details = maxDetailsLength > 0 ? text.trim().slice(0, maxDetailsLength) : text.trim();
  const own = isChordError(error)
    ? (error.details as { readonly message?: MessageData } | undefined)?.message
    : undefined;
  return { message: own ?? fallback, details };
}

/** Redacts every occurrence of a secret token from diagnostic text before logging or display. */
export function redactSecret(text: string, secret: string): string {
  if (secret.length === 0) {
    return text;
  }
  return text.split(secret).join("[REDACTED]");
}

const CONTROL_CHARS_PATTERN = /[\p{Cc}\p{Cf}]/u;

/** Extracts the lowercase hostname from a `Host` header, rejecting multi-value or control chars. */
export function hostnameOf(hostHeader: string | null): string {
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
export function omitUndefined<T extends Record<string, unknown>>(record: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as Partial<T>;
}
