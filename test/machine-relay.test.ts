import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type {
  Connection,
  connectionFetch,
  openProcess,
  RemoteExecutionEnv,
  Transport,
  TransportEvents,
} from "@earendil-works/pi-roam/v1/worker";
import { relayed } from "../src/relayed.ts";
import { holderTicketKey, LocalRelay } from "../src/server-machine-relay.ts";
import { withTestScope } from "../src/testing.ts";
import { RelayedMachineConnections } from "../src/worker-machine-env.ts";

describe("LocalRelay and relayed transport", () => {
  it("echoes payloads through ticketed Unix socket and rejects revoked tickets", async () => {
    await withTestScope(async (scope) => {
      const dataDir = await scope.makeTempDir("kit-relay-");
      let closedCount = 0;

      const relay = await LocalRelay.start(
        dataDir,
        (_ticketed, token, events: TransportEvents) => {
          events.data(Buffer.from(`hello:${token}`));
          const transport: Transport = {
            write: (chunk) => {
              events.data(chunk);
            },
            close: () => {
              closedCount += 1;
            },
          };
          return Promise.resolve(transport);
        },
        "pi-kit-test-relay",
      );
      scope.defer(() => relay.end());

      const target = relay.issue({ key: "m1 server", machine: "m1" });
      const received: string[] = [];
      let endedReason: unknown;

      const transport = await relayed(
        target,
        "tok-1",
        {
          data: (chunk) => received.push(Buffer.from(chunk).toString("utf8")),
          log: () => undefined,
          end: (reason) => {
            endedReason = reason;
          },
        },
        "test",
      );

      transport.write(Buffer.from("ping"));
      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.equal(received.join(""), "hello:tok-1ping");

      relay.revokeMachine("m1");
      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(endedReason !== undefined);
      assert.ok(closedCount >= 1);

      await assert.rejects(
        () =>
          relayed(
            target,
            "tok-2",
            {
              data: () => undefined,
              log: () => undefined,
              end: () => undefined,
            },
            "test",
          ),
        /unknown or revoked ticket/,
      );

      assert.equal(
        holderTicketKey("m1", {
          kind: "agent",
          workspace: "ws-1" as WorkspaceId,
          session: "sess-1" as Parameters<typeof holderTicketKey>[1] extends {
            readonly kind: "agent";
            readonly session: infer S;
          }
            ? S
            : never,
        }),
        "m1 ws-1 sess-1",
      );
    });
  });

  it("rotates cached worker connections when ticket changes and rejects calls after close", async () => {
    let ticketNum = 0;
    let closedConnections = 0;
    let closedHttp = 0;

    class FakeConnection {
      info() {
        return Promise.resolve({
          os: "linux" as const,
          arch: "x64",
          home: "/home/dev",
          pid: 1,
          hostname: "fake",
        });
      }
      close() {
        closedConnections += 1;
        return Promise.resolve();
      }
    }

    const connections = new RelayedMachineConnections<string>({
      lookup: () => {
        ticketNum += 1;
        return Promise.resolve({
          socket: "/tmp/nonexistent.sock",
          ticket: `ticket-${ticketNum}`,
        });
      },
      filesOf: (m) => `test:${m}`,
      Connection: FakeConnection as unknown as typeof Connection,
      RemoteExecutionEnv: {} as unknown as typeof RemoteExecutionEnv,
      openProcess: {} as unknown as typeof openProcess,
      connectionFetch: (() => ({
        fetch: () => Promise.resolve(new Response("ok")),
        close: () => {
          closedHttp += 1;
        },
      })) as unknown as typeof connectionFetch,
    });

    await connections.info("m1", "ws1" as WorkspaceId, BACKGROUND_CONTEXT);
    await connections.info("m1", "ws1" as WorkspaceId, BACKGROUND_CONTEXT);
    assert.equal(closedConnections, 1);
    assert.equal(closedHttp, 1);

    await connections.close();
    assert.equal(closedConnections, 2);
    await assert.rejects(
      () => connections.info("m1", "ws1" as WorkspaceId, BACKGROUND_CONTEXT),
      /closed/,
    );
  });
});
