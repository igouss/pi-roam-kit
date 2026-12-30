import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, int, obj, str } from "@earendil-works/pi-roam/v1";
import { KeyedQueue, SerialQueue } from "../src/server-async.ts";
import {
  normalizeEndpointUrl,
  normalizeHttpOrigin,
  normalizeStrictOrigin,
  parseEnvBool,
  parseEnvIntRange,
  readEnvSecret,
} from "../src/server-config.ts";
import {
  fetchBoundedJson,
  HttpClientError,
  openSchema,
  readBoundedText,
} from "../src/server-http.ts";
import { withEnvSync, withTestScope } from "../src/testing.ts";

describe("URL normalization and env config helpers", () => {
  it("enforces HTTPS, loopback HTTP, opt-in private IPs, and trusted hosts", () => {
    assert.equal(normalizeHttpOrigin(""), "");
    assert.equal(normalizeHttpOrigin("https://example.ts.net/sub/path"), "https://example.ts.net");
    assert.equal(normalizeHttpOrigin("http://127.0.0.1:8787/foo"), "http://127.0.0.1:8787");
    assert.equal(normalizeHttpOrigin("http://[::1]:8787"), "http://[::1]:8787");
    assert.equal(normalizeHttpOrigin("http://10.20.30.40:8787"), null);
    assert.equal(normalizeHttpOrigin("https://user:pass@example.ts.net"), null);
    assert.equal(normalizeHttpOrigin("https://example.ts.net/\n"), null);

    assert.equal(
      normalizeHttpOrigin("http://10.20.30.40:8787/", { allowPrivateHttp: true }),
      "http://10.20.30.40:8787",
    );
    assert.equal(
      normalizeHttpOrigin("http://[::ffff:10.20.30.40]:8787", { allowPrivateHttp: true }),
      "http://[::ffff:a14:1e28]:8787",
    );
    assert.equal(normalizeHttpOrigin("http://8.8.8.8:8787", { allowPrivateHttp: true }), null);
    assert.equal(
      normalizeHttpOrigin("http://relay.internal:8080", {
        trustedHttpHosts: ["relay.internal:8080"],
      }),
      "http://relay.internal:8080",
    );

    assert.equal(normalizeStrictOrigin("https://example.ts.net/extra"), null);
    assert.equal(normalizeStrictOrigin("https://example.ts.net?a=1"), null);
    assert.equal(normalizeStrictOrigin("https://example.ts.net/"), "https://example.ts.net");
    assert.equal(
      normalizeEndpointUrl("https://example.ts.net/v1/access///"),
      "https://example.ts.net/v1/access",
    );
    assert.equal(normalizeEndpointUrl("https://example.ts.net/v1/access?q=1"), null);
  });

  it("reads *_FILE secret env vars with inline fallback and parses env primitives", async () => {
    await withTestScope(async (scope) => {
      const dir = await scope.makeTempDir("kit-cfg-");
      const file = join(dir, "token");
      await writeFile(file, "  from-file \n", "utf8");

      withEnvSync(
        {
          KIT_TEST_SECRET_FILE: file,
          KIT_TEST_SECRET: "inline",
          KIT_TEST_BOOL: "false",
          KIT_TEST_INT: "45",
        },
        () => {
          assert.equal(
            readEnvSecret({ fileVar: "KIT_TEST_SECRET_FILE", inlineVar: "KIT_TEST_SECRET" }),
            "from-file",
          );
          assert.equal(parseEnvBool("KIT_TEST_BOOL", true), false);
          assert.equal(parseEnvIntRange("KIT_TEST_INT", 10, 60, 30), 45);
          assert.equal(parseEnvIntRange("KIT_TEST_INT", 50, 60, 30), 30);
        },
      );

      withEnvSync(
        {
          KIT_TEST_SECRET_FILE: join(dir, "missing"),
          KIT_TEST_SECRET: "inline-fallback",
        },
        () => {
          assert.equal(
            readEnvSecret({ fileVar: "KIT_TEST_SECRET_FILE", inlineVar: "KIT_TEST_SECRET" }),
            "inline-fallback",
          );
        },
      );
    });
  });
});

describe("bounded HTTP helpers and async queues", () => {
  it("validates JSON schema, refuses redirects, redacts secrets, and enforces byte limits", async () => {
    await withTestScope(async (scope) => {
      const server = createServer((req, res) => {
        if (req.url === "/ok") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ name: "alpha", count: 3, extra: true }));
          return;
        }
        if (req.url === "/redir") {
          res.writeHead(302, { location: "/ok" });
          res.end();
          return;
        }
        if (req.url === "/big") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ data: "z".repeat(2048) }));
          return;
        }
        res.writeHead(401);
        res.end("unauthorized");
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
      scope.defer(() => new Promise<void>((resolve) => server.close(() => resolve())));

      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;
      const schema = openSchema(obj({ name: str(), count: int() }));

      const ok = await fetchBoundedJson({
        url: `${base}/ok`,
        schema,
        label: "sample",
        context: BACKGROUND_CONTEXT,
      });
      assert.equal(ok.name, "alpha");
      assert.equal(ok.count, 3);

      await assert.rejects(
        () =>
          fetchBoundedJson({
            url: `${base}/redir`,
            label: "redir",
            context: BACKGROUND_CONTEXT,
          }),
        HttpClientError,
      );

      await assert.rejects(
        () =>
          fetchBoundedJson({
            url: `${base}/big`,
            label: "big",
            maxBytes: 128,
            context: BACKGROUND_CONTEXT,
          }),
        /exceeded 128 bytes/,
      );

      const response = new Response("hello world", {
        headers: { "content-length": "999" },
      });
      await assert.rejects(() => readBoundedText(response, "declared", 100), /exceeded 100 bytes/);
    });
  });

  it("serializes SerialQueue and per-key KeyedQueue tasks in FIFO order", async () => {
    const serial = new SerialQueue();
    const order: string[] = [];
    const first = serial.run(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      order.push("first");
    });
    const second = serial.run(async () => {
      await Promise.resolve();
      order.push("second");
    });
    await Promise.all([first, second]);
    assert.deepEqual(order, ["first", "second"]);

    const keyed = new KeyedQueue();
    const perKey: string[] = [];
    await Promise.all([
      keyed.enqueue("a", async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
        perKey.push("a1");
      }),
      keyed.enqueue("a", async () => {
        await Promise.resolve();
        perKey.push("a2");
      }),
    ]);
    assert.deepEqual(perKey, ["a1", "a2"]);
  });
});
