import { createConnection } from "node:net";
import type { Transport, TransportEvents } from "@earendil-works/pi-roam/v1/worker";
import type { RelayTarget } from "./contract.ts";

/** Connects to a local ticketed Unix-socket relay for `target` and `token`, returning a `pi-env` `Transport`. */
export async function relayed(
  target: RelayTarget,
  token: string,
  events: TransportEvents,
  errorPrefix = "pi-roam-kit",
): Promise<Transport> {
  const socket = createConnection(target.socket);
  let head: Buffer = Buffer.alloc(0);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      cleanup();
      socket.destroy();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error(`${errorPrefix}: local relay closed before answering`));
    };
    const onData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const newline = head.indexOf(0x0a);
      if (newline === -1) {
        return;
      }
      cleanup();
      const line = head.subarray(0, newline).toString("utf8");
      const rest = head.subarray(newline + 1);
      if (line === "ok") {
        attachStream(socket, rest, events);
        resolve();
        return;
      }
      socket.destroy();
      reject(
        new Error(
          line.startsWith("error ")
            ? line.slice(6)
            : `${errorPrefix}: local relay answered ${line}`,
        ),
      );
    };
    const cleanup = () => {
      socket.off("error", onError);
      socket.off("close", onClose);
      socket.off("data", onData);
    };
    socket.on("error", onError);
    socket.on("close", onClose);
    socket.on("data", onData);
    socket.write(`${target.ticket} ${token}\n`);
  });

  return {
    write: (data: Uint8Array) => {
      if (!socket.destroyed) {
        socket.write(data);
      }
    },
    close: async () => {
      if (socket.destroyed) {
        return;
      }
      await new Promise<void>((resolve) => {
        socket.once("close", () => resolve());
        socket.end();
      });
    },
  };
}

function attachStream(
  socket: ReturnType<typeof createConnection>,
  initial: Buffer,
  events: TransportEvents,
): void {
  let ended = false;
  const finish = (reason: string) => {
    if (ended) {
      return;
    }
    ended = true;
    events.end(reason);
  };
  socket.on("data", (chunk: Buffer) => events.data(chunk));
  socket.on("error", (error) => finish(`relay error: ${error.message}`));
  socket.on("close", () => finish("relay closed"));
  if (initial.length > 0) {
    events.data(initial);
  }
}
