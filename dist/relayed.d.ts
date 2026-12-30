import type { Transport, TransportEvents } from "@earendil-works/pi-roam/v1/worker";
import type { RelayTarget } from "./contract.ts";
/** Connects to a local ticketed Unix-socket relay for `target` and `token`, returning a `pi-env` `Transport`. */
export declare function relayed(target: RelayTarget, token: string, events: TransportEvents, errorPrefix?: string): Promise<Transport>;
