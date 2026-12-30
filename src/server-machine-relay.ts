import { createHash, randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Admission,
  type AdmitSelf,
  allow,
  BACKGROUND_CONTEXT,
  type Caller,
  type Context,
  type Ctx,
  constant,
  deny,
  type FacetHost,
  type FolderPath,
  type KindName,
  type MessageData,
  type PiRoamPrincipal,
  type Self,
  type SessionId,
  type ThingId,
  until,
  type Watchable,
  type WorkspaceId,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
  Connection,
  callerOfPrincipal,
  connectionFetch,
  givesTo,
  placedFolder,
  RemoteExecutionEnv,
  remoteUploadsDir,
  type Transport,
  type TransportEvents,
} from "@earendil-works/pi-roam/v1/server";
import {
  keptTerminals,
  type MachineConnection,
  type MachineConnector,
  type MachineHost,
  type MachinePlatform,
  machineAvailable,
} from "@earendil-works/pi-roam/v1/server/environments";
import type { RelayTarget } from "./contract.ts";

/** Base metadata stored for each ticket issued by `LocalRelay`. */
export interface Ticketed {
  readonly key: string;
  readonly machine: string;
}

/** Factory opening the upstream `pi-env` byte transport for an authorized ticket holder. */
export type OpenLocalChannel<T extends Ticketed> = (
  ticketed: T,
  token: string,
  events: TransportEvents,
  signal: AbortSignal,
) => Promise<Transport>;

interface OpenChannel {
  readonly key: string;
  readonly socket: Socket;
  readonly transport: Transport;
}

/**
 * Local Unix-socket relay multiplexing `pi-env` byte channels from the Pi Roam server and session
 * workers into server-owned upstream transports, gated by per-holder revocable tickets.
 */
export class LocalRelay<T extends Ticketed> {
  readonly socket: string;
  readonly #server: Server;
  readonly #dir: string;
  readonly #tickets = new Map<string, T>();
  readonly #byKey = new Map<string, string>();
  readonly #open = new Set<OpenChannel>();

  private constructor(socket: string, server: Server, dir: string) {
    this.socket = socket;
    this.#server = server;
    this.#dir = dir;
  }

  /** Starts a local Unix-socket relay scoped to `dataDir` under `socketPrefix`. */
  static async start<T extends Ticketed>(
    dataDir: string,
    open: OpenLocalChannel<T>,
    socketPrefix = "pi-roam-kit-relay",
  ): Promise<LocalRelay<T>> {
    const suffix = createHash("sha256").update(dataDir).digest("hex").slice(0, 8);
    const dir = join(tmpdir(), `${socketPrefix}-${suffix}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { mode: 0o700 });
    const socket = join(dir, "relay.sock");

    const relay = new LocalRelay<T>(
      socket,
      createServer((client) => relay.#serve(client, open)),
      dir,
    );
    await new Promise<void>((resolve, reject) => {
      relay.#server.once("error", reject);
      relay.#server.listen(socket, () => resolve());
    });
    return relay;
  }

  /** Issues or returns the existing revocable ticket for `ticketed.key`. */
  issue(ticketed: T): RelayTarget {
    let ticket = this.#byKey.get(ticketed.key);
    if (ticket === undefined) {
      ticket = randomBytes(32).toString("hex");
      this.#byKey.set(ticketed.key, ticket);
    }
    this.#tickets.set(ticket, ticketed);
    return { socket: this.socket, ticket };
  }

  /** Revokes a holder ticket and closes all open channels belonging to `key`. */
  revoke(key: string): void {
    const ticket = this.#byKey.get(key);
    if (ticket !== undefined) {
      this.#byKey.delete(key);
      this.#tickets.delete(ticket);
    }
    this.close(key);
  }

  /** Revokes every holder ticket and closes every channel associated with `machine`. */
  revokeMachine(machine: string): void {
    for (const ticketed of [...this.#tickets.values()]) {
      if (ticketed.machine === machine) {
        this.revoke(ticketed.key);
      }
    }
  }

  /** Closes all active channels for `key` while keeping its ticket issued. */
  close(key: string): void {
    for (const entry of [...this.#open]) {
      if (entry.key === key) {
        this.#drop(entry);
      }
    }
  }

  /** Closes every active channel across all holders. */
  closeAll(): void {
    for (const entry of [...this.#open]) {
      this.#drop(entry);
    }
  }

  /** Closes all active channels, stops listening, and removes the temporary socket directory. */
  async end(): Promise<void> {
    this.closeAll();
    await new Promise<void>((resolve) => this.#server.close(() => resolve()));
    await rm(this.#dir, { recursive: true, force: true });
  }

  #drop(entry: OpenChannel): void {
    if (!this.#open.delete(entry)) {
      return;
    }
    entry.socket.destroy();
    Promise.resolve(entry.transport.close()).catch(() => undefined);
  }

  #serve(client: Socket, open: OpenLocalChannel<T>): void {
    let entry: OpenChannel | undefined;
    const opening = new AbortController();
    let head: Buffer = Buffer.alloc(0);
    let handshakeDone = false;

    const onHandshakeData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf(0x0a);
      if (end === -1) {
        if (head.length > 4096) {
          client.end("error handshake line too long\n");
          client.destroy();
        }
        return;
      }
      handshakeDone = true;
      client.off("data", onHandshakeData);
      const line = head.subarray(0, end).toString("utf8");
      const rest = head.subarray(end + 1);
      const space = line.indexOf(" ");
      if (space <= 0) {
        client.end("error invalid handshake\n");
        return;
      }
      const ticket = line.slice(0, space);
      const token = line.slice(space + 1);
      this.#connect(client, open, ticket, token, rest, opening.signal)
        .then((opened) => {
          entry = opened;
        })
        .catch(() => undefined);
    };

    client.on("data", onHandshakeData);
    client.on("error", () => {
      opening.abort();
      if (entry !== undefined) {
        this.#drop(entry);
      }
    });
    client.on("close", () => {
      if (!handshakeDone) {
        opening.abort();
      }
      if (entry !== undefined) {
        this.#drop(entry);
      }
    });
  }

  async #connect(
    client: Socket,
    open: OpenLocalChannel<T>,
    ticket: string,
    token: string,
    initial: Buffer,
    signal: AbortSignal,
  ): Promise<OpenChannel | undefined> {
    const ticketed = this.#tickets.get(ticket);
    if (ticketed === undefined || token.length === 0 || /[\r\n\s]/.test(token)) {
      client.end("error unknown or revoked ticket\n");
      return undefined;
    }

    let channel: OpenChannel | undefined;
    let early: Uint8Array[] | undefined = [];
    const events: TransportEvents = {
      data: (chunk) => {
        if (early !== undefined) {
          early.push(chunk);
        } else if (!client.destroyed) {
          client.write(chunk);
        }
      },
      log: () => undefined,
      end: () => {
        if (channel === undefined) {
          client.end();
        } else {
          this.#drop(channel);
        }
      },
    };

    try {
      const transport = await open(ticketed, token, events, signal);
      if (client.destroyed) {
        await Promise.resolve(transport.close()).catch(() => undefined);
        return undefined;
      }
      channel = { key: ticketed.key, socket: client, transport };
      this.#open.add(channel);
      client.write("ok\n");
      for (const chunk of early) {
        client.write(chunk);
      }
      early = undefined;
      if (initial.length > 0) {
        transport.write(initial);
      }
      client.on("data", (chunk: Buffer) => {
        transport.write(chunk);
      });
      return channel;
    } catch (error) {
      if (!client.destroyed) {
        const message = (error instanceof Error ? error.message : String(error))
          .replace(/\s+/g, " ")
          .slice(0, 500);
        client.end(`error ${message}\n`);
      }
      return undefined;
    }
  }
}

interface GiveAnswer {
  readonly kind: string;
  readonly ticks: readonly string[];
}

/** Returns whether `answers` grant `caller` `Work` (agents) or `Use` (people) on `machine` of `kindName`. */
export function worksOnMachineKind(
  answers: Readonly<Record<string, GiveAnswer>>,
  kindName: string,
  machine: ThingId,
  caller: Caller,
): boolean {
  const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
  return answer !== undefined && answer.kind === kindName && machineAvailable(caller, answer);
}

/** Serves a worker-only `targets` remote contract admitted by live `Work` on `kindName`. */
export function serveMachineTargets<TMachineId extends ThingId>(spec: {
  readonly host: FacetHost<PiRoamPrincipal>;
  readonly contract: unknown;
  readonly kindName: KindName | string;
  readonly errorPrefix: string;
  readonly deniedMessage?: MessageData;
  readonly getTarget: (
    args: {
      readonly machine: TMachineId;
      readonly workspace: WorkspaceId;
      readonly session: SessionId;
    },
    self: Self<PiRoamPrincipal>,
    ctx: Ctx<PiRoamPrincipal>,
  ) => Promise<RelayTarget>;
}): void {
  const denied: Admission<never> = deny(
    `${spec.errorPrefix}: not an agent working on this machine here`,
    spec.deniedMessage,
  );
  const allowed: Admission<Record<string, never>> = allow({});

  const admit = (
    { workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: TMachineId },
    principal: PiRoamPrincipal,
    self: AdmitSelf,
  ): Watchable<Admission<Record<string, never>>> => {
    const caller = callerOfPrincipal(principal);
    if (caller.kind !== "agent") {
      return constant(denied);
    }
    const answers = givesTo(self, workspace, caller);
    return self.derive([answers], ([now]) =>
      worksOnMachineKind(now, spec.kindName, machine, caller) ? allowed : denied,
    );
  };

  const serve = spec.host.serve as unknown as (
    contract: unknown,
    impl: (
      params: { readonly workspace: WorkspaceId; readonly machine: TMachineId },
      principal: PiRoamPrincipal,
      admitted: Record<string, never>,
      self: Self<PiRoamPrincipal>,
    ) => unknown,
    options: { readonly admit: typeof admit },
  ) => void;

  serve(
    spec.contract,
    ({ workspace, machine }, principal, _admitted, self) => {
      const session = principal.kind === "worker" ? principal.session : undefined;
      return {
        target: (ctx: Ctx<PiRoamPrincipal>) => {
          if (session === undefined) {
            throw new Error(`${spec.errorPrefix}: only session workers open machine targets`);
          }
          return spec.getTarget(
            { machine, workspace, session },
            self as Parameters<typeof spec.getTarget>[1],
            ctx,
          );
        },
      };
    },
    { admit },
  );
}

/** Minimal reference shape for a reactive `works: boolean` holder facet. */
export interface WorkWatch {
  readonly works: Watchable<boolean>;
  release(): void;
}

/** Tracks issued holder tickets with race-safe acquisition and automatic Work-loss revocation. */
export class TicketedChannelTracker<
  TTicket extends Ticketed & { readonly work: WorkWatch | undefined },
> {
  readonly #tickets = new Map<string, TTicket>();
  readonly #stops = new Map<string, AbortController>();

  /** Acquires or reuses a ticket for `key`, guarding against concurrent acquisition races. */
  async acquire(spec: {
    readonly key: string;
    readonly liveCtx: Promise<Ctx<PiRoamPrincipal>>;
    readonly relay: () => LocalRelay<TTicket>;
    readonly create: (own: Ctx<PiRoamPrincipal>) => Promise<TTicket>;
  }): Promise<TTicket> {
    const existing = this.#tickets.get(spec.key);
    if (existing !== undefined) {
      return existing;
    }
    const own = await spec.liveCtx;
    const created = await spec.create(own);
    const raced = this.#tickets.get(spec.key);
    if (raced !== undefined) {
      created.work?.release();
      return raced;
    }
    this.#tickets.set(spec.key, created);
    if (created.work !== undefined) {
      const stop = new AbortController();
      this.#stops.set(spec.key, stop);
      this.#followWork(created, created.work, spec.relay, withAbortSignal(stop.signal, own)).catch(
        () => undefined,
      );
    }
    return created;
  }

  /** Revokes every ticket and cancels every `Work` watcher associated with `machine`. */
  forget(machine: string, relay: LocalRelay<TTicket>): void {
    relay.revokeMachine(machine);
    for (const [key, ticket] of [...this.#tickets]) {
      if (ticket.machine !== machine) {
        continue;
      }
      this.#tickets.delete(key);
      this.#stops.get(key)?.abort();
      this.#stops.delete(key);
      ticket.work?.release();
    }
  }

  async #followWork(
    ticket: TTicket,
    work: WorkWatch,
    relay: () => LocalRelay<TTicket>,
    context: Context,
  ): Promise<void> {
    try {
      for (;;) {
        await until(work.works, (allowed) => !allowed, context);
        relay().close(ticket.key);
        await until(work.works, (allowed) => allowed, context);
      }
    } catch {
      return;
    }
  }
}

/** Formats the canonical ticket key for a server or agent holder on `machine`. */
export function holderTicketKey(
  machine: string,
  holder:
    | { readonly kind: "server" }
    | { readonly kind: "agent"; readonly workspace: WorkspaceId; readonly session: SessionId },
): string {
  return holder.kind === "server"
    ? `${machine} server`
    : `${machine} ${holder.workspace} ${holder.session}`;
}

/** Builds a Pi Roam `MachineConnector` backed by a local ticketed Unix-socket relay. */
export function createRelayedMachineConnector<TMachineId extends string>(spec: {
  readonly kind: KindName;
  readonly filesOf: (machine: TMachineId) => string;
  readonly getTarget: (machine: TMachineId, context: Context) => Promise<RelayTarget>;
  readonly transport: (
    target: RelayTarget,
    token: string,
    events: TransportEvents,
  ) => Promise<Transport>;
  readonly connections?: WeakMap<MachineHost, Connection>;
  readonly rootCwd?: string;
}): MachineConnector {
  return {
    kind: spec.kind,
    connect: async (machine, context): Promise<MachineConnection> => {
      const typed = machine as unknown as TMachineId;
      const connection = new Connection({
        transport: async (token, events) =>
          spec.transport(await spec.getTarget(typed, BACKGROUND_CONTEXT), token, events),
      });
      const env = new RemoteExecutionEnv({
        connection,
        id: spec.filesOf(typed),
        cwd: spec.rootCwd ?? "/",
      });

      let platform: MachinePlatform;
      let home: FolderPath;
      let uploads: string;
      try {
        const info = await connection.info(context.abortSignal);
        platform = info.os === "windows" ? "windows" : "posix";
        uploads = remoteUploadsDir(info);
        const placed = await placedFolder(env, info.home, context);
        if (!placed.ok) {
          throw placed.error;
        }
        home = placed.value;
      } catch (error) {
        connection.close().catch(() => undefined);
        throw error;
      }

      const http = connectionFetch(connection);
      const host: MachineHost = {
        env,
        hidden: [],
        platform,
        home,
        uploads,
        terminals: keptTerminals(connection),
        fetch: http.fetch,
      };
      spec.connections?.set(host, connection);
      return {
        host,
        close: () => {
          http.close();
          connection.close().catch(() => undefined);
        },
      };
    },
  };
}
