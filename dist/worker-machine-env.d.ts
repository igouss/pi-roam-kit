import { type Context, type FacetHost, type PiRoamPrincipal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Connection, chord, connectionFetch, type ExecutionEnv, openProcess, RemoteExecutionEnv, type RemoteInfo } from "@earendil-works/pi-roam/v1/worker";
import { type MachineProcess, type MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/pi-roam/v1/worker/harness";
import type { RelayTarget } from "./contract.ts";
/** Dependencies injected into `RelayedMachineConnections`. */
export interface RelayedMachineConnecting<TMachineId extends string> {
    readonly lookup: (machine: TMachineId, workspace: WorkspaceId, context: Context) => Promise<RelayTarget>;
    readonly filesOf: (machine: TMachineId) => string;
    readonly errorPrefix?: string;
    readonly Connection: typeof Connection;
    readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
    readonly openProcess: typeof openProcess;
    readonly connectionFetch: typeof connectionFetch;
}
/**
 * Worker-side per-(workspace, machine) `pi-env` connection cache routed through a ticketed Unix
 * relay, automatically guarding against closed caches and ticket/socket rotation.
 */
export declare class RelayedMachineConnections<TMachineId extends string> {
    #private;
    constructor(connecting: RelayedMachineConnecting<TMachineId>);
    env(machine: TMachineId, workspace: WorkspaceId, location: HarnessLocation, context: Context): Promise<ExecutionEnv>;
    process(machine: TMachineId, workspace: WorkspaceId, location: HarnessLocation, options: MachineProcessOptions, context: Context): Promise<MachineProcess>;
    fetch(machine: TMachineId, workspace: WorkspaceId, input: string | URL | Request, init: RequestInit | undefined, context: Context): Promise<Response>;
    info(machine: TMachineId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo>;
    close(): Promise<void>;
}
/** Registers a worker `MachineEnvs` contribution backed by `RelayedMachineConnections`. */
export declare function contributeRelayedMachineEnvs<TMachineId extends string>(spec: {
    readonly host: FacetHost<PiRoamPrincipal>;
    readonly pluginId: string;
    readonly kind: import("@earendil-works/pi-roam/v1").KindName;
    readonly lookup: (machine: TMachineId, workspace: WorkspaceId, ctx: Parameters<Parameters<typeof chord>[0]>[0]) => Promise<RelayTarget>;
    readonly filesOf: (machine: TMachineId) => string;
    readonly errorPrefix?: string;
}): void;
