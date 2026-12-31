import { sanitizeText } from "./merkle_capsule.js";

export const SOLANA_MEMO_V2_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SOLANA_SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";

export const SOLANA_RPC_ENDPOINTS = Object.freeze({
  devnet: "https://api.devnet.solana.com",
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
});

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map([...BASE58_ALPHABET].map((ch, idx) => [ch, idx]));

export function encodeBase58(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (input.length === 0) return "";
  const digits = [];
  for (let i = 0; i < input.length; i += 1) {
    let carry = input[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "";
  for (let i = 0; i < input.length && input[i] === 0; i += 1) {
    out += "1";
  }
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

export function decodeBase58(str) {
  if (typeof str !== "string" || str.length === 0) {
    throw new Error("Base58 string must be non-empty");
  }
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    const val = BASE58_MAP.get(str[i]);
    if (val === undefined) {
      throw new Error(`Invalid Base58 character "${str[i]}"`);
    }
    let carry = val;
    for (let j = 0; j < bytes.length; j += 1) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < str.length && str[i] === "1"; i += 1) {
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

function encodeCompactU16(n) {
  const out = [];
  let rem = n;
  while (true) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    elem |= 0x80;
    out.push(elem);
  }
  return Uint8Array.from(out);
}

export function formatChronoMemo({ year = 2026, merkleRoot, milestoneCount, owner = "dustin" }) {
  if (typeof merkleRoot !== "string" || !/^[0-9a-f]{64}$/.test(merkleRoot)) {
    throw new Error("merkleRoot must be a 64-char hex SHA-256 digest");
  }
  const cleanOwner = sanitizeText(owner || "dustin", 32).replace(/\|/g, "-") || "dustin";
  const count = Number.isFinite(Number(milestoneCount)) ? Math.max(1, Math.round(Number(milestoneCount))) : 1;
  return `CHRONO2026|v1|${year}|${merkleRoot}|count=${count}|owner=${cleanOwner}`;
}

/**
 * Builds a real unsigned Solana Legacy Transaction Message embedding an SPL Memo v2 instruction.
 * No private keys are ever generated or handled by this local-first tool.
 */
export function buildSolanaMemoTransaction({
  feePayer = SOLANA_SYSTEM_PROGRAM_ID,
  recentBlockhash = SOLANA_SYSTEM_PROGRAM_ID,
  memoText,
}) {
  const payerBytes = decodeBase58(feePayer);
  if (payerBytes.length !== 32) throw new Error("feePayer must decode to 32 bytes");
  const blockhashBytes = decodeBase58(recentBlockhash);
  if (blockhashBytes.length !== 32) throw new Error("recentBlockhash must decode to 32 bytes");
  const memoProgramBytes = decodeBase58(SOLANA_MEMO_V2_PROGRAM_ID);
  const memoBytes = new TextEncoder().encode(memoText);
  if (memoBytes.length > 566) {
    throw new Error("Memo payload exceeds conservative 566-byte Solana transaction limit");
  }

  // Legacy Message header: [numRequiredSignatures=1, numReadonlySigned=0, numReadonlyUnsigned=1]
  // Accounts: [feePayer (writable signer), MemoSq4... (readonly unsigned)]
  // Instruction: programIdIndex=1, accountIndices=[0], data=memoBytes
  const parts = [
    Uint8Array.from([1, 0, 1]),
    encodeCompactU16(2),
    payerBytes,
    memoProgramBytes,
    blockhashBytes,
    encodeCompactU16(1), // 1 instruction
    Uint8Array.from([1]), // programIdIndex -> Memo v2
    encodeCompactU16(1),
    Uint8Array.from([0]), // signer account index -> feePayer
    encodeCompactU16(memoBytes.length),
    memoBytes,
  ];

  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  const messageBytes = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of parts) {
    messageBytes.set(part, offset);
    offset += part.length;
  }

  // Unsigned transaction envelope: [numSigs=1, 64 zero bytes, messageBytes]
  const txBytes = new Uint8Array(1 + 64 + messageBytes.length);
  txBytes[0] = 1;
  txBytes.set(messageBytes, 65);

  return {
    programId: SOLANA_MEMO_V2_PROGRAM_ID,
    feePayer,
    recentBlockhash,
    memoText,
    memoByteLength: memoBytes.length,
    messageBase64: Buffer.from(messageBytes).toString("base64"),
    unsignedTxBase64: Buffer.from(txBytes).toString("base64"),
  };
}

export async function fetchLatestSolanaBlockhash({
  network = "devnet",
  fetchImpl = globalThis.fetch,
} = {}) {
  const endpoint = SOLANA_RPC_ENDPOINTS[network];
  if (!endpoint) throw new Error(`Unsupported Solana network "${network}"`);

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getLatestBlockhash",
      params: [{ commitment: "finalized" }],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Solana RPC HTTP ${res.status}`);
  }
  const payload = await res.json();
  if (payload.error) {
    throw new Error(`Solana RPC error: ${payload.error.message || JSON.stringify(payload.error)}`);
  }
  const value = payload?.result?.value;
  if (!value?.blockhash) {
    throw new Error("Solana RPC response missing blockhash");
  }
  return {
    network,
    endpoint,
    blockhash: value.blockhash,
    lastValidBlockHeight: value.lastValidBlockHeight ?? null,
    slot: payload?.result?.context?.slot ?? null,
  };
}

/**
 * Verifies on-chain via Solana JSON-RPC `getTransaction` that a finalized signature
 * contains an SPL Memo v2 log/instruction matching the capsule's Merkle root.
 */
export async function verifySolanaMemoSignature({
  signature,
  expectedMerkleRoot,
  network = "devnet",
  fetchImpl = globalThis.fetch,
}) {
  if (typeof signature !== "string" || signature.length < 32 || signature.length > 100) {
    throw new Error("Invalid Solana transaction signature format");
  }
  decodeBase58(signature);
  if (typeof expectedMerkleRoot !== "string" || !/^[0-9a-f]{64}$/.test(expectedMerkleRoot)) {
    throw new Error("expectedMerkleRoot must be a 64-char hex digest");
  }
  const endpoint = SOLANA_RPC_ENDPOINTS[network];
  if (!endpoint) throw new Error(`Unsupported Solana network "${network}"`);

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTransaction",
      params: [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Solana RPC HTTP ${res.status}`);
  }
  const data = await res.json();
  if (data.error) {
    throw new Error(`Solana RPC error: ${data.error.message || JSON.stringify(data.error)}`);
  }
  const tx = data.result;
  if (!tx) {
    return { verified: false, reason: "transaction_not_found", network, signature };
  }
  if (tx.meta?.err) {
    return { verified: false, reason: "transaction_failed_onchain", network, signature };
  }

  const memoTexts = [];
  const logs = Array.isArray(tx.meta?.logMessages) ? tx.meta.logMessages : [];
  for (const log of logs) {
    const m = /Program log: Memo \(len \d+\): "([^"]+)"/.exec(log);
    if (m) memoTexts.push(m[1]);
  }
  const instructions = tx.transaction?.message?.instructions || [];
  for (const ix of instructions) {
    if (ix?.program === "spl-memo" && typeof ix.parsed === "string") {
      memoTexts.push(ix.parsed);
    }
  }

  const matchedMemo = memoTexts.find((txt) => txt.includes(expectedMerkleRoot));
  return {
    verified: Boolean(matchedMemo),
    reason: matchedMemo ? "merkle_root_anchored_on_solana" : "memo_root_mismatch",
    network,
    signature,
    slot: tx.slot ?? null,
    blockTime: tx.blockTime ?? null,
    memoTexts,
  };
}
