const encoder = new TextEncoder();
const sha = async (data) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const hex = (bytes) =>
  [...bytes].map((n) => n.toString(16).padStart(2, "0")).join("");
const unhex = (value) =>
  Uint8Array.from(value.match(/../g) ?? [], (s) => parseInt(s, 16));
const b64 = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
const unb64 = (value) => Uint8Array.from(atob(value), (ch) => ch.charCodeAt(0));
export const cipherFingerprint = async (ciphers) =>
  hex(await sha(encoder.encode(JSON.stringify(ciphers))));
export async function allowedProtectedRecord(record, root) {
  if (
    !record ||
    !/^([a-f0-9-]{36})$/.test(record.id) ||
    !/^([a-f0-9-]{36})$/.test(record.staffId) ||
    !Array.isArray(record.ciphers) ||
    record.ciphers.length !== 3 ||
    !record.ciphers.some(Boolean) ||
    record.ciphers.some(
      (p) =>
        p !== null &&
        (typeof p !== "string" ||
          !/^([a-f0-9]{2})+$/.test(p) ||
          p.length > 100000),
    ) ||
    !Array.isArray(record.proof) ||
    record.proof.length > 16
  )
    return false;
  let value = await sha(
    new Uint8Array([
      0,
      ...encoder.encode(
        JSON.stringify([record.id, record.staffId, ...record.ciphers]),
      ),
    ]),
  );
  for (const step of record.proof) {
    if (
      !step ||
      !["left", "right"].includes(step.side) ||
      !/^([a-f0-9]{64})$/.test(step.hash)
    )
      return false;
    const sibling = unhex(step.hash);
    value = await sha(
      new Uint8Array([
        1,
        ...(step.side === "left" ? sibling : value),
        ...(step.side === "left" ? value : sibling),
      ]),
    );
  }
  return hex(value) === root;
}
export async function exportAuthorized(request, config, now = Date.now()) {
  if (now >= Date.parse(config.expiresAt)) return false;
  const header = request.headers.get("x-rota-export-token") ?? "",
    match = /^([a-f0-9]{64})$/.exec(header);
  if (!match) return false;
  const actual = await sha(encoder.encode(match[1])),
    expected = unhex(config.tokenHash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
export async function readTransferJson(request, limit = 200000) {
  const stated = Number(request.headers.get("content-length"));
  if (Number.isFinite(stated) && stated > limit)
    throw new Error("Request limit");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing request");
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > limit) {
        void reader.cancel();
        throw new Error("Request limit");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
const envelopeContext = (config) =>
  encoder.encode(
    [
      "rota-protected-transfer-v1",
      config.generation,
      config.merkleRoot,
      config.destinationAppId,
    ].join("|"),
  );
export async function encryptTransfer(records, config) {
  const data = encoder.encode(
    JSON.stringify({ generation: config.generation, records }),
  );
  if (data.length > 100000) throw new Error("Response limit");
  const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"],
    ),
    nonce = crypto.getRandomValues(new Uint8Array(12));
  const publicKey = await crypto.subtle.importKey(
    "spki",
    unb64(config.publicKey),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
  const wrapped = await crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    publicKey,
    await crypto.subtle.exportKey("raw", key),
  );
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: envelopeContext(config) },
    key,
    data,
  );
  return {
    generation: config.generation,
    wrappedKey: b64(new Uint8Array(wrapped)),
    nonce: b64(nonce),
    ciphertext: b64(new Uint8Array(ciphertext)),
  };
}
export async function decryptTransfer(envelope, privateKey, config) {
  if (
    envelope?.generation !== config.generation ||
    typeof envelope.wrappedKey !== "string" ||
    envelope.wrappedKey.length > 1500 ||
    typeof envelope.nonce !== "string" ||
    envelope.nonce.length > 32 ||
    typeof envelope.ciphertext !== "string" ||
    envelope.ciphertext.length > 140000
  )
    throw new Error("Invalid envelope");
  const rsa = await crypto.subtle.importKey(
    "pkcs8",
    unb64(privateKey),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["decrypt"],
  );
  const rawKey = await crypto.subtle.decrypt(
    { name: "RSA-OAEP" },
    rsa,
    unb64(envelope.wrappedKey),
  );
  const aes = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, [
    "decrypt",
  ]);
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: unb64(envelope.nonce),
      additionalData: envelopeContext(config),
    },
    aes,
    unb64(envelope.ciphertext),
  );
  if (plain.byteLength > 100000) throw new Error("Response limit");
  const payload = JSON.parse(new TextDecoder().decode(plain));
  if (
    payload?.generation !== config.generation ||
    !Array.isArray(payload.records) ||
    !payload.records.length ||
    payload.records.length > config.maxBatch
  )
    throw new Error("Invalid records");
  return payload.records;
}
export async function protectedExportReply(
  request,
  { config, decrypt, now = Date.now() },
) {
  const headers = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
  if (now >= Date.parse(config.expiresAt))
    return new Response("Export expired", { status: 410, headers });
  if (!(await exportAuthorized(request, config, now)))
    return new Response("Unauthorized", { status: 401, headers });
  let body;
  try {
    body = await readTransferJson(request);
    if (
      body?.generation !== config.generation ||
      !Array.isArray(body.records) ||
      !body.records.length ||
      body.records.length > config.maxBatch ||
      new Set(body.records.map((p) => p?.id)).size !== body.records.length
    )
      throw new Error("Invalid batch");
    for (const record of body.records)
      if (!(await allowedProtectedRecord(record, config.merkleRoot)))
        throw new Error("Unapproved record");
  } catch {
    return new Response("Invalid transfer batch", { status: 400, headers });
  }
  try {
    const pending = body.records.map(async (record) => {
      const values = {};
      for (let i = 0; i < 3; i++) {
        const field = ["reason", "decision_notes", "conflict_notes"][i];
        const cipher = record.ciphers[i];
        values[field] = cipher === null ? null : await decrypt(cipher);
        if (cipher !== null && typeof values[field] !== "string")
          throw new Error("Source decryption unavailable");
      }
      return {
        id: record.id,
        staffId: record.staffId,
        sourceCipherHash: await cipherFingerprint(record.ciphers),
        proof: record.proof,
        values,
      };
    });
    const settled = await Promise.allSettled(pending);
    if (settled.some((result) => result.status !== "fulfilled"))
      throw new Error("Source decryption unavailable");
    const records = settled.map((result) => result.value);
    return Response.json(await encryptTransfer(records, config), { headers });
  } catch {
    return new Response("Protected export unavailable", {
      status: 503,
      headers,
    });
  }
}
