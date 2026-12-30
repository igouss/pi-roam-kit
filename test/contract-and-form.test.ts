import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plugin } from "@earendil-works/pi-roam/v1";
import {
  hostnameOf,
  omitUndefined,
  pluginProblemError,
  problemOf,
  redactSecret,
} from "../src/contract.ts";
import {
  formatEpoch,
  parseIntRange,
  secretUpdateOf,
  splitLines,
  splitTokens,
} from "../src/form.ts";

const testPlugin = plugin("test.kit");
const testMessages = testPlugin.messages({
  en: {
    fallback: "Fallback",
    custom: "Custom",
  },
});

describe("contract helpers", () => {
  it("normalizes host headers and rejects multi-value, malformed IPv6, and control chars", () => {
    assert.equal(hostnameOf("Example.COM:8443"), "example.com");
    assert.equal(hostnameOf("[::1]:8787"), "[::1]");
    assert.equal(hostnameOf("[::1]"), "[::1]");
    assert.equal(hostnameOf("[::1]junk"), "");
    assert.equal(hostnameOf("[::1]:abc"), "");
    assert.equal(hostnameOf("  pi.tailnet.ts.net  "), "pi.tailnet.ts.net");
    assert.equal(hostnameOf("a.example, b.example"), "");
    assert.equal(hostnameOf("[::1"), "");
    assert.equal(hostnameOf("bad\r\nhost"), "");
    assert.equal(hostnameOf(null), "");
    assert.equal(hostnameOf(""), "");
  });

  it("maps PluginProblemError and unknown errors into structured Problem objects", () => {
    const fallback = testMessages.message("fallback");
    const custom = testMessages.message("custom");

    const structured = pluginProblemError(custom, "detail text");
    assert.deepEqual(problemOf(structured, fallback), {
      message: custom,
      details: "detail text",
    });

    const long = "x".repeat(600);
    const mapped = problemOf(new Error(long), fallback, 50);
    assert.deepEqual(mapped.message, fallback);
    assert.equal(mapped.details.length, 50);
  });

  it("redacts secrets and omits undefined keys without mutating input", () => {
    assert.equal(redactSecret("tok=abc and tok=abc", "abc"), "tok=[REDACTED] and tok=[REDACTED]");
    assert.equal(redactSecret("unchanged", ""), "unchanged");

    const source = { a: 1, b: undefined, c: "ok", d: null };
    assert.deepEqual(omitUndefined(source), { a: 1, c: "ok", d: null });
    assert.equal("b" in omitUndefined(source), false);
  });
});

describe("form helpers", () => {
  it("computes SecretUpdate actions for clear, set, and keep", () => {
    assert.deepEqual(secretUpdateOf("ignored", true), { kind: "clear" });
    assert.deepEqual(secretUpdateOf("  my-secret  ", false), { kind: "set", value: "my-secret" });
    assert.deepEqual(secretUpdateOf("   ", false), { kind: "keep" });
  });

  it("parses bounded integers, tokens, comment-stripped lines, and epochs", () => {
    assert.deepEqual(parseIntRange(" 42 ", 1, 100), { ok: true, value: 42 });
    assert.deepEqual(parseIntRange("0", 1, 100), { ok: false });
    assert.deepEqual(parseIntRange("101", 1, 100), { ok: false });
    assert.deepEqual(parseIntRange("12.5", 1, 100), { ok: false });
    assert.deepEqual(parseIntRange("12abc", 1, 100), { ok: false });

    assert.deepEqual(splitTokens(" a, b  c\n\td "), ["a", "b", "c", "d"]);
    assert.deepEqual(splitLines(" # comment\nfoo.com\n\n  bar.com  \n# trailing"), [
      "foo.com",
      "bar.com",
    ]);

    assert.equal(formatEpoch(null, "Never"), "Never");
    assert.ok(formatEpoch(1_700_000_000_000, "Never").length > 0);
  });
});
