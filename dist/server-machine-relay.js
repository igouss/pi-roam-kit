import { createHash, randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allow, BACKGROUND_CONTEXT, constant, deny, until, withAbortSignal, } from "@earendil-works/pi-roam/v1";
import { Connection, callerOfPrincipal, connectionFetch, givesTo, placedFolder, RemoteExecutionEnv, remoteUploadsDir, } from "@earendil-works/pi-roam/v1/server";
import { keptTerminals, machineAvailable, } from "@earendil-works/pi-roam/v1/server/environments";
/**
 * Local Unix-socket relay multiplexing `pi-env` byte channels from the Pi Roam server and session
 * workers into server-owned upstream transports, gated by per-holder revocable tickets.
 */
export class LocalRelay {
    socket;
    #server;
    #dir;
    #tickets = new Map();
    #byKey = new Map();
    #open = new Set();
    constructor(socket, server, dir) {
        this.socket = socket;
        this.#server = server;
        this.#dir = dir;
    }
    /** Starts a local Unix-socket relay scoped to `dataDir` under `socketPrefix`. */
    static async start(dataDir, open, socketPrefix = "pi-roam-kit-relay") {
        const suffix = createHash("sha256").update(dataDir).digest("hex").slice(0, 8);
        const dir = join(tmpdir(), `${socketPrefix}-${suffix}`);
        await rm(dir, { recursive: true, force: true });
        await mkdir(dir, { mode: 0o700 });
        const socket = join(dir, "relay.sock");
        const relay = new LocalRelay(socket, createServer((client) => relay.#serve(client, open)), dir);
        await new Promise((resolve, reject) => {
            relay.#server.once("error", reject);
            relay.#server.listen(socket, () => resolve());
        });
        return relay;
    }
    /** Issues or returns the existing revocable ticket for `ticketed.key`. */
    issue(ticketed) {
        let ticket = this.#byKey.get(ticketed.key);
        if (ticket === undefined) {
            ticket = randomBytes(32).toString("hex");
            this.#byKey.set(ticketed.key, ticket);
        }
        this.#tickets.set(ticket, ticketed);
        return { socket: this.socket, ticket };
    }
    /** Revokes a holder ticket and closes all open channels belonging to `key`. */
    revoke(key) {
        const ticket = this.#byKey.get(key);
        if (ticket !== undefined) {
            this.#byKey.delete(key);
            this.#tickets.delete(ticket);
        }
        this.close(key);
    }
    /** Revokes every holder ticket and closes every channel associated with `machine`. */
    revokeMachine(machine) {
        for (const ticketed of [...this.#tickets.values()]) {
            if (ticketed.machine === machine) {
                this.revoke(ticketed.key);
            }
        }
    }
    /** Closes all active channels for `key` while keeping its ticket issued. */
    close(key) {
        for (const entry of [...this.#open]) {
            if (entry.key === key) {
                this.#drop(entry);
            }
        }
    }
    /** Closes every active channel across all holders. */
    closeAll() {
        for (const entry of [...this.#open]) {
            this.#drop(entry);
        }
    }
    /** Closes all active channels, stops listening, and removes the temporary socket directory. */
    async end() {
        this.closeAll();
        await new Promise((resolve) => this.#server.close(() => resolve()));
        await rm(this.#dir, { recursive: true, force: true });
    }
    #drop(entry) {
        if (!this.#open.delete(entry)) {
            return;
        }
        entry.socket.destroy();
        Promise.resolve(entry.transport.close()).catch(() => undefined);
    }
    #serve(client, open) {
        let entry;
        const opening = new AbortController();
        let head = Buffer.alloc(0);
        let handshakeDone = false;
        const onHandshakeData = (chunk) => {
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
    async #connect(client, open, ticket, token, initial, signal) {
        const ticketed = this.#tickets.get(ticket);
        if (ticketed === undefined || token.length === 0 || /[\r\n\s]/.test(token)) {
            client.end("error unknown or revoked ticket\n");
            return undefined;
        }
        let channel;
        let early = [];
        const events = {
            data: (chunk) => {
                if (early !== undefined) {
                    early.push(chunk);
                }
                else if (!client.destroyed) {
                    client.write(chunk);
                }
            },
            log: () => undefined,
            end: () => {
                if (channel === undefined) {
                    client.end();
                }
                else {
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
            client.on("data", (chunk) => {
                transport.write(chunk);
            });
            return channel;
        }
        catch (error) {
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
/** Returns whether `answers` grant `caller` `Work` (agents) or `Use` (people) on `machine` of `kindName`. */
export function worksOnMachineKind(answers, kindName, machine, caller) {
    const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
    return answer !== undefined && answer.kind === kindName && machineAvailable(caller, answer);
}
/** Serves a worker-only `targets` remote contract admitted by live `Work` on `kindName`. */
export function serveMachineTargets(spec) {
    const denied = deny(`${spec.errorPrefix}: not an agent working on this machine here`, spec.deniedMessage);
    const allowed = allow({});
    const admit = ({ workspace, machine }, principal, self) => {
        const caller = callerOfPrincipal(principal);
        if (caller.kind !== "agent") {
            return constant(denied);
        }
        const answers = givesTo(self, workspace, caller);
        return self.derive([answers], ([now]) => worksOnMachineKind(now, spec.kindName, machine, caller) ? allowed : denied);
    };
    const serve = spec.host.serve;
    serve(spec.contract, ({ workspace, machine }, principal, _admitted, self) => {
        const session = principal.kind === "worker" ? principal.session : undefined;
        return {
            target: (ctx) => {
                if (session === undefined) {
                    throw new Error(`${spec.errorPrefix}: only session workers open machine targets`);
                }
                return spec.getTarget({ machine, workspace, session }, self, ctx);
            },
        };
    }, { admit });
}
/** Tracks issued holder tickets with race-safe acquisition and automatic Work-loss revocation. */
export class TicketedChannelTracker {
    #tickets = new Map();
    #stops = new Map();
    /** Acquires or reuses a ticket for `key`, guarding against concurrent acquisition races. */
    async acquire(spec) {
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
            this.#followWork(created, created.work, spec.relay, withAbortSignal(stop.signal, own)).catch(() => undefined);
        }
        return created;
    }
    /** Revokes every ticket and cancels every `Work` watcher associated with `machine`. */
    forget(machine, relay) {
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
    async #followWork(ticket, work, relay, context) {
        try {
            for (;;) {
                await until(work.works, (allowed) => !allowed, context);
                relay().close(ticket.key);
                await until(work.works, (allowed) => allowed, context);
            }
        }
        catch {
            return;
        }
    }
}
/** Formats the canonical ticket key for a server or agent holder on `machine`. */
export function holderTicketKey(machine, holder) {
    return holder.kind === "server"
        ? `${machine} server`
        : `${machine} ${holder.workspace} ${holder.session}`;
}
/** Builds a Pi Roam `MachineConnector` backed by a local ticketed Unix-socket relay. */
export function createRelayedMachineConnector(spec) {
    return {
        kind: spec.kind,
        connect: async (machine, context) => {
            const typed = machine;
            const connection = new Connection({
                transport: async (token, events) => spec.transport(await spec.getTarget(typed, BACKGROUND_CONTEXT), token, events),
            });
            const env = new RemoteExecutionEnv({
                connection,
                id: spec.filesOf(typed),
                cwd: spec.rootCwd ?? "/",
            });
            let platform;
            let home;
            let uploads;
            try {
                const info = await connection.info(context.abortSignal);
                platform = info.os === "windows" ? "windows" : "posix";
                uploads = remoteUploadsDir(info);
                const placed = await placedFolder(env, info.home, context);
                if (!placed.ok) {
                    throw placed.error;
                }
                home = placed.value;
            }
            catch (error) {
                connection.close().catch(() => undefined);
                throw error;
            }
            const http = connectionFetch(connection);
            const host = {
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
