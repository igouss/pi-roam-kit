import {
  type Context,
  contribute,
  type FacetHost,
  type PiRoamPrincipal,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
  Connection,
  type ConnectionFetch,
  chord,
  connectionFetch,
  type ExecutionEnv,
  openProcess,
  RemoteExecutionEnv,
  type RemoteInfo,
  remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/worker";
import {
  MachineEnvs,
  type MachineProcess,
  type MachineProcessOptions,
} from "@earendil-works/pi-roam/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/pi-roam/v1/worker/harness";
import type { RelayTarget } from "./contract.ts";
import { relayed } from "./relayed.ts";

/** Dependencies injected into `RelayedMachineConnections`. */
export interface RelayedMachineConnecting<TMachineId extends string> {
  readonly lookup: (
    machine: TMachineId,
    workspace: WorkspaceId,
    context: Context,
  ) => Promise<RelayTarget>;
  readonly filesOf: (machine: TMachineId) => string;
  readonly errorPrefix?: string;
  readonly Connection: typeof Connection;
  readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
  readonly openProcess: typeof openProcess;
  readonly connectionFetch: typeof connectionFetch;
}

interface KeptConnection {
  readonly target: RelayTarget;
  readonly connection: Connection;
  readonly http: ConnectionFetch;
}

/**
 * Worker-side per-(workspace, machine) `pi-env` connection cache routed through a ticketed Unix
 * relay, automatically guarding against closed caches and ticket/socket rotation.
 */
export class RelayedMachineConnections<TMachineId extends string> {
  readonly #connecting: RelayedMachineConnecting<TMachineId>;
  readonly #kept = new Map<string, KeptConnection>();
  #closed = false;

  constructor(connecting: RelayedMachineConnecting<TMachineId>) {
    this.#connecting = connecting;
  }

  async env(
    machine: TMachineId,
    workspace: WorkspaceId,
    location: HarnessLocation,
    context: Context,
  ): Promise<ExecutionEnv> {
    const { connection } = await this.#connected(machine, workspace, context);
    return new this.#connecting.RemoteExecutionEnv({
      connection,
      id: this.#connecting.filesOf(machine),
      cwd: location.folder,
    });
  }

  async process(
    machine: TMachineId,
    workspace: WorkspaceId,
    location: HarnessLocation,
    options: MachineProcessOptions,
    context: Context,
  ): Promise<MachineProcess> {
    const { connection } = await this.#connected(machine, workspace, context);
    return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
  }

  async fetch(
    machine: TMachineId,
    workspace: WorkspaceId,
    input: string | URL | Request,
    init: RequestInit | undefined,
    context: Context,
  ): Promise<Response> {
    const { http } = await this.#connected(machine, workspace, context);
    return http.fetch(input, init);
  }

  async info(machine: TMachineId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo> {
    const { connection } = await this.#connected(machine, workspace, context);
    return connection.info(context.abortSignal);
  }

  async close(): Promise<void> {
    this.#closed = true;
    const entries = [...this.#kept.values()];
    this.#kept.clear();
    await Promise.all(
      entries.map(async ({ connection, http }) => {
        http.close();
        await Promise.resolve(connection.close()).catch(() => undefined);
      }),
    );
  }

  async #connected(
    machine: TMachineId,
    workspace: WorkspaceId,
    context: Context,
  ): Promise<KeptConnection> {
    const target = await this.#connecting.lookup(machine, workspace, context);
    if (this.#closed) {
      const prefix = this.#connecting.errorPrefix ?? "pi-roam-kit";
      throw new Error(`${prefix}: worker machine connections closed`);
    }
    return this.#connectionFor(`${workspace}\0${machine}`, target);
  }

  #connectionFor(key: string, target: RelayTarget): KeptConnection {
    const kept = this.#kept.get(key);
    if (
      kept !== undefined &&
      kept.target.socket === target.socket &&
      kept.target.ticket === target.ticket
    ) {
      return kept;
    }
    if (kept !== undefined) {
      kept.http.close();
      Promise.resolve(kept.connection.close()).catch(() => undefined);
    }
    const prefix = this.#connecting.errorPrefix ?? "pi-roam-kit";
    const connection = new this.#connecting.Connection({
      transport: (token, events) => relayed(target, token, events, prefix),
    });
    const next: KeptConnection = {
      target,
      connection,
      http: this.#connecting.connectionFetch(connection),
    };
    this.#kept.set(key, next);
    return next;
  }
}

/** Registers a worker `MachineEnvs` contribution backed by `RelayedMachineConnections`. */
export function contributeRelayedMachineEnvs<TMachineId extends string>(spec: {
  readonly host: FacetHost<PiRoamPrincipal>;
  readonly pluginId: string;
  readonly kind: import("@earendil-works/pi-roam/v1").KindName;
  readonly lookup: (
    machine: TMachineId,
    workspace: WorkspaceId,
    ctx: Parameters<Parameters<typeof chord>[0]>[0],
  ) => Promise<RelayTarget>;
  readonly filesOf: (machine: TMachineId) => string;
  readonly errorPrefix?: string;
}): void {
  contribute(spec.host, spec.pluginId as Parameters<typeof contribute>[1], (part) => {
    const connections = part.open(
      () =>
        Promise.resolve(
          new RelayedMachineConnections<TMachineId>({
            lookup: (machine, workspace, context) =>
              chord((ctx) => spec.lookup(machine, workspace, ctx), context),
            filesOf: spec.filesOf,
            ...(spec.errorPrefix === undefined ? {} : { errorPrefix: spec.errorPrefix }),
            Connection,
            RemoteExecutionEnv,
            openProcess,
            connectionFetch,
          }),
        ),
      (opened) => opened.close(),
    );

    part.contribute(MachineEnvs, [
      {
        kind: spec.kind,
        env: (machine, workspace, location, context) =>
          connections.value.env(machine as unknown as TMachineId, workspace, location, context),
        process: (machine, workspace, location, options, context) =>
          connections.value.process(
            machine as unknown as TMachineId,
            workspace,
            location,
            options,
            context,
          ),
        fetch: (machine, workspace, input, init, context) =>
          connections.value.fetch(
            machine as unknown as TMachineId,
            workspace,
            input,
            init,
            context,
          ),
        uploads: async (machine, workspace, context) =>
          remoteUploadsDir(
            await connections.value.info(machine as unknown as TMachineId, workspace, context),
          ),
      },
    ]);
  });
}
