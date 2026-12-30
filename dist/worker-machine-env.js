import { contribute, } from "@earendil-works/pi-roam/v1";
import { Connection, chord, connectionFetch, openProcess, RemoteExecutionEnv, remoteUploadsDir, } from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs, } from "@earendil-works/pi-roam/v1/worker/environments";
import { relayed } from "./relayed.js";
/**
 * Worker-side per-(workspace, machine) `pi-env` connection cache routed through a ticketed Unix
 * relay, automatically guarding against closed caches and ticket/socket rotation.
 */
export class RelayedMachineConnections {
    #connecting;
    #kept = new Map();
    #closed = false;
    constructor(connecting) {
        this.#connecting = connecting;
    }
    async env(machine, workspace, location, context) {
        const { connection } = await this.#connected(machine, workspace, context);
        return new this.#connecting.RemoteExecutionEnv({
            connection,
            id: this.#connecting.filesOf(machine),
            cwd: location.folder,
        });
    }
    async process(machine, workspace, location, options, context) {
        const { connection } = await this.#connected(machine, workspace, context);
        return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
    }
    async fetch(machine, workspace, input, init, context) {
        const { http } = await this.#connected(machine, workspace, context);
        return http.fetch(input, init);
    }
    async info(machine, workspace, context) {
        const { connection } = await this.#connected(machine, workspace, context);
        return connection.info(context.abortSignal);
    }
    async close() {
        this.#closed = true;
        const entries = [...this.#kept.values()];
        this.#kept.clear();
        await Promise.all(entries.map(async ({ connection, http }) => {
            http.close();
            await Promise.resolve(connection.close()).catch(() => undefined);
        }));
    }
    async #connected(machine, workspace, context) {
        const target = await this.#connecting.lookup(machine, workspace, context);
        if (this.#closed) {
            const prefix = this.#connecting.errorPrefix ?? "pi-roam-kit";
            throw new Error(`${prefix}: worker machine connections closed`);
        }
        return this.#connectionFor(`${workspace}\0${machine}`, target);
    }
    #connectionFor(key, target) {
        const kept = this.#kept.get(key);
        if (kept !== undefined &&
            kept.target.socket === target.socket &&
            kept.target.ticket === target.ticket) {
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
        const next = {
            target,
            connection,
            http: this.#connecting.connectionFetch(connection),
        };
        this.#kept.set(key, next);
        return next;
    }
}
/** Registers a worker `MachineEnvs` contribution backed by `RelayedMachineConnections`. */
export function contributeRelayedMachineEnvs(spec) {
    contribute(spec.host, spec.pluginId, (part) => {
        const connections = part.open(() => Promise.resolve(new RelayedMachineConnections({
            lookup: (machine, workspace, context) => chord((ctx) => spec.lookup(machine, workspace, ctx), context),
            filesOf: spec.filesOf,
            ...(spec.errorPrefix === undefined ? {} : { errorPrefix: spec.errorPrefix }),
            Connection,
            RemoteExecutionEnv,
            openProcess,
            connectionFetch,
        })), (opened) => opened.close());
        part.contribute(MachineEnvs, [
            {
                kind: spec.kind,
                env: (machine, workspace, location, context) => connections.value.env(machine, workspace, location, context),
                process: (machine, workspace, location, options, context) => connections.value.process(machine, workspace, location, options, context),
                fetch: (machine, workspace, input, init, context) => connections.value.fetch(machine, workspace, input, init, context),
                uploads: async (machine, workspace, context) => remoteUploadsDir(await connections.value.info(machine, workspace, context)),
            },
        ]);
    });
}
