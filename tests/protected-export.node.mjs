import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  allowedProtectedRecord,
  protectedExportReply,
  decryptTransfer,
  readTransferJson,
} from "../src/lib/protected-export-protocol.js";
const token = "a".repeat(64),
  sha = (value) => createHash("sha256").update(value).digest();
const source = {
  id: "11111111-1111-4111-8111-111111111111",
  staffId: "22222222-2222-4222-8222-222222222222",
  ciphers: ["aabbcc", null, null],
  proof: [],
};
const root = sha(
  Buffer.concat([
    Buffer.from([0]),
    Buffer.from(JSON.stringify([source.id, source.staffId, ...source.ciphers])),
  ]),
).toString("hex");
const keys = await crypto.subtle.generateKey(
  {
    name: "RSA-OAEP",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["encrypt", "decrypt"],
);
const privateKey = Buffer.from(await crypto.subtle.exportKey("pkcs8", keys.privateKey)).toString(
  "base64",
);
const config = {
  generation: "test",
  destinationAppId: "test-destination",
  snapshotId: "snapshot",
  expectedRecords: 1,
  merkleRoot: root,
  tokenHash: sha(token).toString("hex"),
  publicKey: Buffer.from(await crypto.subtle.exportKey("spki", keys.publicKey)).toString("base64"),
  expiresAt: "2099-01-01T00:00:00Z",
  maxBatch: 10,
};
const request = (records = [source], secret = token) =>
  new Request("https://source.invalid/api/public/hooks/protected-text-export", {
    method: "POST",
    headers: { "x-rota-export-token": secret, "content-type": "application/json" },
    body: JSON.stringify({ generation: "test", records }),
  });
test("uncredentialed requests fail before any source decryption", async () => {
  let calls = 0;
  const r = await protectedExportReply(request([source], "bad"), {
    config,
    decrypt: async () => {
      calls++;
    },
  });
  assert.equal(r.status, 401);
  assert.equal(calls, 0);
});
test("expired job cannot access the source service", async () => {
  let calls = 0;
  const r = await protectedExportReply(request(), {
    config,
    decrypt: async () => {
      calls++;
    },
    now: Date.parse(config.expiresAt) + 1,
  });
  assert.equal(r.status, 410);
  assert.equal(calls, 0);
});
test("Merkle scope refuses different ciphertext, staff owner or source id", async () => {
  assert.equal(await allowedProtectedRecord(source, root), true);
  for (const patch of [
    { id: "33333333-3333-4333-8333-333333333333" },
    { staffId: "33333333-3333-4333-8333-333333333333" },
    { ciphers: ["aabbcd", null, null] },
  ]) {
    let calls = 0;
    const r = await protectedExportReply(request([{ ...source, ...patch }]), {
      config,
      decrypt: async () => {
        calls++;
      },
    });
    assert.equal(r.status, 400);
    assert.equal(calls, 0);
  }
});
test("approved source text leaves only in a destination-key encrypted envelope", async () => {
  let calls = 0;
  const r = await protectedExportReply(request(), {
    config,
    decrypt: async (cipher) => {
      assert.equal(cipher, "aabbcc");
      calls++;
      return "Fictional protected leave text";
    },
  });
  assert.equal(r.status, 200);
  const text = await r.text();
  assert.doesNotMatch(text, /Fictional|11111111/);
  const envelope = JSON.parse(text),
    records = await decryptTransfer(envelope, privateKey, config);
  assert.equal(records[0].values.reason, "Fictional protected leave text");
  assert.equal(records[0].values.decision_notes, null);
  assert.equal(calls, 1);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
});
test("wrong destination binding or changed encrypted payload fails authentication", async () => {
  const r = await protectedExportReply(request(), { config, decrypt: async () => "Synthetic" }),
    envelope = await r.json();
  await assert.rejects(
    decryptTransfer(envelope, privateKey, { ...config, destinationAppId: "another-app" }),
  );
  await assert.rejects(
    decryptTransfer(
      { ...envelope, ciphertext: envelope.ciphertext.slice(0, -8) + "AAAAAAAA" },
      privateKey,
      config,
    ),
  );
});
test("source service errors never leak their message or an empty successful export", async () => {
  const r = await protectedExportReply(request(), {
    config,
    decrypt: async () => {
      throw new Error("PRIVATE SOURCE DETAIL");
    },
  });
  assert.equal(r.status, 503);
  assert.equal(await r.text(), "Protected export unavailable");
});
test("request byte limits and duplicate records fail closed", async () => {
  await assert.rejects(
    readTransferJson(
      new Request("https://test.invalid", { method: "POST", body: "x".repeat(100) }),
      10,
    ),
  );
  let calls = 0;
  const r = await protectedExportReply(request([source, source]), {
    config,
    decrypt: async () => {
      calls++;
    },
  });
  assert.equal(r.status, 400);
  assert.equal(calls, 0);
});
