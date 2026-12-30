import { type Caller, type Context, type Ctx, type FacetHost, type KindName, type MessageData, type PiRoamPrincipal, type Self, type SessionId, type ThingId, type Watchable, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Connection, type Transport, type TransportEvents } from "@earendil-works/pi-roam/v1/server";
import { type MachineConnector, type MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { RelayTarget } from "./contract.ts";
/** Base metadata stored for each ticket issued by `LocalRelay`. */
export interface Ticketed {
    readonly key: string;
    readonly machine: string;
}
/** Factory opening the upstream `pi-env` byte transport for an authorized ticket holder. */
export type OpenLocalChannel<T extends Ticketed> = (ticketed: T, token: string, events: TransportEvents, signal: AbortSignal) => Promise<Transport>;
/**
 * Local Unix-socket relay multiplexing `pi-env` byte channels from the Pi Roam server and session
 * workers into server-owned upstream transports, gated by per-holder revocable tickets.
 */
export declare class LocalRelay<T extends Ticketed> {
    #private;
    readonly socket: string;
    private constructor();
    /** Starts a local Unix-socket relay scoped to `dataDir` under `socketPrefix`. */
    static start<T extends Ticketed>(dataDir: string, open: OpenLocalChannel<T>, socketPrefix?: string): Promise<LocalRelay<T>>;
    /** Issues or returns the existing revocable ticket for `ticketed.key`. */
    issue(ticketed: T): RelayTarget;
    /** Revokes a holder ticket and closes all open channels belonging to `key`. */
    revoke(key: string): void;
    /** Revokes every holder ticket and closes every channel associated with `machine`. */
    revokeMachine(machine: string): void;
    /** Closes all active channels for `key` while keeping its ticket issued. */
    close(key: string): void;
    /** Closes every active channel across all holders. */
    closeAll(): void;
    /** Closes all active channels, stops listening, and removes the temporary socket directory. */
    end(): Promise<void>;
}
interface GiveAnswer {
    readonly kind: string;
    readonly ticks: readonly string[];
}
/** Returns whether `answers` grant `caller` `Work` (agents) or `Use` (people) on `machine` of `kindName`. */
export declare function worksOnMachineKind(answers: Readonly<Record<string, GiveAnswer>>, kindName: string, machine: ThingId, caller: Caller): boolean;
/** Serves a worker-only `targets` remote contract admitted by live `Work` on `kindName`. */
export declare function serveMachineTargets<TMachineId extends ThingId>(spec: {
    readonly host: FacetHost<PiRoamPrincipal>;
    readonly contract: unknown;
    readonly kindName: KindName | string;
    readonly errorPrefix: string;
    readonly deniedMessage?: MessageData;
    readonly getTarget: (args: {
        readonly machine: TMachineId;
        readonly workspace: WorkspaceId;
        readonly session: SessionId;
    }, self: Self<PiRoamPrincipal>, ctx: Ctx<PiRoamPrincipal>) => Promise<RelayTarget>;
}): void;
/** Minimal reference shape for a reactive `works: boolean` holder facet. */
export interface WorkWatch {
    readonly works: Watchable<boolean>;
    release(): void;
}
/** Tracks issued holder tickets with race-safe acquisition and automatic Work-loss revocation. */
export declare class TicketedChannelTracker<TTicket extends Ticketed & {
    readonly work: WorkWatch | undefined;
}> {
    #private;
    /** Acquires or reuses a ticket for `key`, guarding against concurrent acquisition races. */
    acquire(spec: {
        readonly key: string;
        readonly liveCtx: Promise<Ctx<PiRoamPrincipal>>;
        readonly relay: () => LocalRelay<TTicket>;
        readonly create: (own: Ctx<PiRoamPrincipal>) => Promise<TTicket>;
    }): Promise<TTicket>;
    /** Revokes every ticket and cancels every `Work` watcher associated with `machine`. */
    forget(machine: string, relay: LocalRelay<TTicket>): void;
}
/** Formats the canonical ticket key for a server or agent holder on `machine`. */
export declare function holderTicketKey(machine: string, holder: {
    readonly kind: "server";
} | {
    readonly kind: "agent";
    readonly workspace: WorkspaceId;
    readonly session: SessionId;
}): string;
/** Builds a Pi Roam `MachineConnector` backed by a local ticketed Unix-socket relay. */
export declare function createRelayedMachineConnector<TMachineId extends string>(spec: {
    readonly kind: KindName;
    readonly filesOf: (machine: TMachineId) => string;
    readonly getTarget: (machine: TMachineId, context: Context) => Promise<RelayTarget>;
    readonly transport: (target: RelayTarget, token: string, events: TransportEvents) => Promise<Transport>;
    readonly connections?: WeakMap<MachineHost, Connection>;
    readonly rootCwd?: string;
}): MachineConnector;
export {};
