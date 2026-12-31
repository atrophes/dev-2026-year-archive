import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import {
  buildMerkleCapsule,
  canonicalJson,
  exportSelectiveProof,
  sanitizeHttpsUrl,
  verifyMerkleProof,
  verifyProofBundle,
  verifySelectiveProofCard,
} from "../src/merkle_capsule.js";
import {
  buildSolanaMemoTransaction,
  decodeBase58,
  encodeBase58,
  formatChronoMemo,
  inspectSolanaMemoTransaction,
  parseChronoMemo,
  SOLANA_MEMO_V2_PROGRAM_ID,
  SOLANA_SYSTEM_PROGRAM_ID,
  verifySolanaMemoSignature,
} from "../src/solana_anchor.js";
import { GEMINI_MODEL, synthesizeOffline, synthesizeWithGemini } from "../src/gemini_synthesizer.js";
import { parseGitHubEventsToMilestones, SAMPLE_2026_MILESTONES } from "../src/github_ingest.js";
import { renderDevToMarkdown, renderStandaloneHtml } from "../src/exporter.js";
import { createArchiveServer } from "../src/server.js";

test("1. Canonical Merkle capsule is deterministic and tamper-evident", () => {
  const reversed = [...SAMPLE_2026_MILESTONES].reverse().map((m) => ({
    tags: m.tags,
    summary: m.summary,
    impact: m.impact,
    category: m.category,
    title: m.title,
    date: m.date,
    id: m.id,
  }));

  const a = buildMerkleCapsule(SAMPLE_2026_MILESTONES, "dustin");
  const b = buildMerkleCapsule(reversed, "dustin");

  assert.equal(a.merkleRoot, b.merkleRoot);
  assert.equal(a.milestoneCount, 14);
  assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}');

  for (let i = 0; i < a.milestones.length; i += 1) {
    const res = verifyMerkleProof(a.milestones[i], a.proofs[i].siblings, a.merkleRoot);
    assert.equal(res.valid, true);
  }

  const tampered = { ...a.milestones[0], impact: 1 };
  const bad = verifyMerkleProof(tampered, a.proofs[0].siblings, a.merkleRoot);
  assert.equal(bad.valid, false);
});

test("2. Rejects invalid calendar dates and strips control/bidi characters", () => {
  assert.throws(
    () => buildMerkleCapsule([{ date: "2026-02-30", title: "Leap impossible" }]),
    /non-existent calendar date/
  );
  const cap = buildMerkleCapsule([
    { date: "2026-05-01", title: "Ship\u202eHidden\u0007Release", category: "shipping", impact: 12 },
  ]);
  assert.equal(cap.milestones[0].title, "Ship Hidden Release");
  assert.equal(cap.milestones[0].impact, 10);
});

test("3. Base58 and Solana SPL Memo v2 transaction builder + RPC verifier", async () => {
  const memoProgramBytes = decodeBase58(SOLANA_MEMO_V2_PROGRAM_ID);
  assert.equal(memoProgramBytes.length, 32);
  assert.equal(encodeBase58(memoProgramBytes), SOLANA_MEMO_V2_PROGRAM_ID);
  const sysBytes = decodeBase58(SOLANA_SYSTEM_PROGRAM_ID);
  assert.equal(sysBytes.length, 32);
  assert.equal(encodeBase58(sysBytes), SOLANA_SYSTEM_PROGRAM_ID);

  const capsule = buildMerkleCapsule(SAMPLE_2026_MILESTONES, "dustin");
  const memoText = formatChronoMemo({
    year: 2026,
    merkleRoot: capsule.merkleRoot,
    milestoneCount: capsule.milestoneCount,
    owner: "dustin",
  });
  const tx = buildSolanaMemoTransaction({ memoText });
  const rawTx = Buffer.from(tx.unsignedTxBase64, "base64");
  assert.equal(rawTx[0], 1); // 1 required signature
  assert.ok(rawTx.subarray(1, 65).every((byte) => byte === 0)); // unsigned placeholder
  assert.ok(rawTx.toString("utf8").includes(capsule.merkleRoot));

  const fakeSig = encodeBase58(new Uint8Array(64).fill(7));
  const mockFetch = async (_url, init) => {
    const reqBody = JSON.parse(init.body);
    assert.equal(reqBody.method, "getTransaction");
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          slot: 412345678,
          blockTime: 1798700000,
          meta: {
            err: null,
            logMessages: [
              `Program ${SOLANA_MEMO_V2_PROGRAM_ID} invoke [1]`,
              `Program log: Memo (len ${memoText.length}): "${memoText}"`,
            ],
          },
          transaction: { message: { instructions: [] } },
        },
      }),
      { status: 200 }
    );
  };

  const okVerify = await verifySolanaMemoSignature({
    signature: fakeSig,
    expectedMerkleRoot: capsule.merkleRoot,
    network: "devnet",
    fetchImpl: mockFetch,
  });
  assert.equal(okVerify.verified, true);
  assert.equal(okVerify.reason, "merkle_root_anchored_on_solana");

  const mismatchVerify = await verifySolanaMemoSignature({
    signature: fakeSig,
    expectedMerkleRoot: "0".repeat(64),
    network: "devnet",
    fetchImpl: mockFetch,
  });
  assert.equal(mismatchVerify.verified, false);
  assert.equal(mismatchVerify.reason, "memo_root_mismatch");
});

test("4. Gemini 2.5 Flash structured synthesis + offline fallback", async () => {
  const capsule = buildMerkleCapsule(SAMPLE_2026_MILESTONES, "dustin");
  const offline = synthesizeOffline(capsule);
  assert.equal(offline.provider, "deterministic-offline");
  assert.ok(offline.headline.includes("14 Verified Milestones"));

  let capturedHeaders = null;
  let capturedBody = null;
  const mockFetch = async (url, init) => {
    assert.ok(url.includes(GEMINI_MODEL));
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    headline: "2026 Year of Systems & Security Engineering",
                    executiveSummary: "Delivered 14 deterministic developer tools and benchmarks.",
                    dominantThemes: ["Zero-dependency reliability", "Cryptographic auditability"],
                    highlightMilestones: ["Go LLM Budget Gateway", "TreasuryGuard MCP Firewall"],
                    goals2027: ["Publish 4 open-source security benchmarks"],
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200 }
    );
  };

  const online = await synthesizeWithGemini(capsule, { apiKey: "test-demo-key", fetchImpl: mockFetch });
  assert.equal(online.provider, "google-gemini-api");
  assert.equal(capturedHeaders["x-goog-api-key"], "test-demo-key");
  assert.equal(capturedBody.generationConfig.responseMimeType, "application/json");
  assert.equal(online.headline, "2026 Year of Systems & Security Engineering");
});

test("5. Public GitHub events parser and HTML/Markdown XSS sanitization", () => {
  const events = [
    {
      type: "PushEvent",
      created_at: "2026-08-15T10:00:00Z",
      repo: { name: "octo/edge-tool" },
      payload: { commits: [{ sha: "abc" }, { sha: "def" }] },
    },
    {
      type: "ReleaseEvent",
      created_at: "2026-09-01T12:00:00Z",
      repo: { name: "octo/edge-tool" },
      payload: {},
    },
  ];
  const parsed = parseGitHubEventsToMilestones(events, "octo");
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].category, "shipping");

  const maliciousCapsule = buildMerkleCapsule(
    [
      {
        date: "2026-10-01",
        title: "<script>alert(1)</script> | Pipe\nBreak",
        category: "security",
        summary: "Test <img src=x onerror=alert(2)>",
        impact: 9,
      },
    ],
    "alice"
  );
  const synth = synthesizeOffline(maliciousCapsule);
  const html = renderStandaloneHtml(maliciousCapsule, synth, {
    memoText: "CHRONO2026|v1|2026",
    programId: SOLANA_MEMO_V2_PROGRAM_ID,
  });
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));

  const md = renderDevToMarkdown(maliciousCapsule, synth, { memoText: "CHRONO2026|v1|2026" });
  assert.ok(md.includes("\\| Pipe Break"));
  assert.ok(md.includes("#newyearchallenge") || md.includes("newyearchallenge"));
});

test("6. HTTP server security headers, payload guards, exports, and 20x concurrency", async () => {
  const mockFetch = async () => new Response("upstream down", { status: 503 });
  const server = createArchiveServer({ fetchImpl: mockFetch });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");

    const sampleRes = await fetch(`${baseUrl}/api/sample`);
    const sample = await sampleRes.json();
    assert.equal(sample.capsule.milestoneCount, 14);
    assert.ok(sample.anchor.memoText.includes(sample.capsule.merkleRoot));

    const fallbackRes = await fetch(`${baseUrl}/api/capsule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: "dustin",
        milestones: SAMPLE_2026_MILESTONES.slice(0, 4),
        geminiApiKey: "invalid-key-triggers-fallback",
      }),
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackData = await fallbackRes.json();
    assert.equal(fallbackData.synthesis.provider, "deterministic-offline");
    assert.ok(fallbackData.synthesisWarning.includes("Gemini fallback used"));

    const oversized = JSON.stringify({ milestones: [{ date: "2026-01-01", title: "x".repeat(1200000) }] });
    const tooLargeStatus = await new Promise((resolve, reject) => {
      let resolved = false;
      const req = http.request(
        `${baseUrl}/api/capsule`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(oversized),
          },
        },
        (res) => {
          res.resume();
          if (!resolved) {
            resolved = true;
            resolve(res.statusCode);
          }
        }
      );
      req.on("error", (err) => {
        if (!resolved && err.code !== "EPIPE" && err.code !== "ECONNRESET") {
          reject(err);
        }
      });
      req.end(oversized);
    });
    assert.equal(tooLargeStatus, 413);

    const htmlRes = await fetch(`${baseUrl}/api/export/html`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: "dustin" }),
    });
    assert.equal(htmlRes.status, 200);
    const htmlBody = await htmlRes.text();
    assert.ok(htmlBody.includes("ChronoCapsule") || htmlBody.includes("2026 Time Capsule") || htmlBody.includes(sample.capsule.merkleRoot));

    const mdRes = await fetch(`${baseUrl}/api/export/markdown`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: "dustin" }),
    });
    assert.equal(mdRes.status, 200);
    const mdBody = await mdRes.text();
    assert.ok(mdBody.includes("Best Use of Solana"));
    assert.ok(mdBody.includes("Best Use of Google AI"));

    // 20-way concurrent /api/verify-proof burst
    const proof = sample.capsule.proofs[3];
    const milestone = sample.capsule.milestones[3];
    const burst = await Promise.all(
      Array.from({ length: 20 }, () =>
        fetch(`${baseUrl}/api/verify-proof`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            milestone,
            siblings: proof.siblings,
            merkleRoot: sample.capsule.merkleRoot,
          }),
        }).then((r) => r.json())
      )
    );
    assert.equal(burst.filter((x) => x.valid).length, 20);

    const metricsRes = await fetch(`${baseUrl}/metrics`);
    const metricsText = await metricsRes.text();
    assert.ok(metricsText.includes("chronocapsule_merkle_proofs_verified_total 20"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("7. v0.2.0 full bundle verifier, Solana tx inspector, 2027 goals export, and chunked guard", async () => {
  const capsule = buildMerkleCapsule(SAMPLE_2026_MILESTONES, "dustin");
  assert.equal(capsule.metrics.quarterlyCounts.length, 4);
  const fullOk = verifyProofBundle(capsule);
  assert.equal(fullOk.valid, true);
  assert.equal(fullOk.verifiedCount, 14);

  const tamperedBundle = {
    ...capsule,
    milestones: capsule.milestones.map((m, idx) => (idx === 2 ? { ...m, impact: 1 } : m)),
  };
  const fullBad = verifyProofBundle(tamperedBundle);
  assert.equal(fullBad.valid, false);
  assert.equal(fullBad.rootMatches, false);

  const invalidProofRes = verifyMerkleProof({ date: "2026-02-31", title: "Bad" }, [], capsule.merkleRoot);
  assert.equal(invalidProofRes.valid, false);
  assert.ok(invalidProofRes.error);

  const memoText = formatChronoMemo({
    year: 2026,
    merkleRoot: capsule.merkleRoot,
    milestoneCount: capsule.milestoneCount,
    owner: "dustin",
  });
  const tx = buildSolanaMemoTransaction({ memoText });
  const inspected = inspectSolanaMemoTransaction(tx.unsignedTxBase64);
  assert.equal(inspected.valid, true);
  assert.equal(inspected.isUnsignedPlaceholder, true);
  assert.equal(inspected.programId, SOLANA_MEMO_V2_PROGRAM_ID);
  assert.equal(inspected.memoText, memoText);

  const goalsMd = renderDevToMarkdown(capsule, synthesizeOffline(capsule), { memoText }, { mode: "goals2027" });
  assert.ok(goalsMd.includes("Goals for 2027"));
  assert.ok(goalsMd.includes("Q1 2027"));

  const server = createArchiveServer({ fetchImpl: async () => new Response("down", { status: 503 }) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const bundleRes = await fetch(`${baseUrl}/api/verify-bundle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ capsule }),
    });
    const bundleJson = await bundleRes.json();
    assert.equal(bundleJson.valid, true);
    assert.equal(bundleJson.verifiedCount, 14);

    const inspectRes = await fetch(`${baseUrl}/api/solana/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unsignedTxBase64: tx.unsignedTxBase64 }),
    });
    const inspectJson = await inspectRes.json();
    assert.equal(inspectJson.valid, true);
    assert.equal(inspectJson.memoText, memoText);

    const goalsRes = await fetch(`${baseUrl}/api/export/markdown`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: "dustin", mode: "goals2027" }),
    });
    assert.equal(goalsRes.status, 200);
    const goalsText = await goalsRes.text();
    assert.ok(goalsText.includes("My 2027 Engineering Roadmap"));

    const emptyMilestonesRes = await fetch(`${baseUrl}/api/capsule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: "dustin", milestones: [] }),
    });
    assert.equal(emptyMilestonesRes.status, 400);

    const metricsText = await (await fetch(`${baseUrl}/metrics`)).text();
    assert.ok(metricsText.includes("chronocapsule_bundles_verified_total 1"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("8. v0.3.0 duplicate IDs, credentialed repoUrl guard, bundle count tampering, and strict Solana tx parser", async () => {
  assert.throws(
    () =>
      buildMerkleCapsule([
        { id: "dup-1", date: "2026-04-01", title: "First milestone" },
        { id: "dup-1", date: "2026-04-02", title: "Second milestone" },
      ]),
    /Duplicate milestone id/
  );

  const sanitizedCap = buildMerkleCapsule([
    { id: "safe-1", date: "2026-04-03", title: "Valid link", repoUrl: "https://github.com/atrophes/dev-2026-year-archive" },
    { id: "bad-1", date: "2026-04-04", title: "Cred leak", repoUrl: "https://user:secret@github.com/org/repo" },
  ]);
  assert.equal(sanitizedCap.milestones[0].repoUrl, "https://github.com/atrophes/dev-2026-year-archive");
  assert.equal(sanitizedCap.milestones[1].repoUrl, "");

  const html = renderStandaloneHtml(sanitizedCap, synthesizeOffline(sanitizedCap), {
    memoText: "CHRONO2026|v1|2026",
    programId: SOLANA_MEMO_V2_PROGRAM_ID,
  });
  assert.ok(html.includes('href="https://github.com/atrophes/dev-2026-year-archive"'));
  assert.equal(html.includes("secret@"), false);

  const tamperedCountBundle = { ...sanitizedCap, milestoneCount: 99 };
  const badCount = verifyProofBundle(tamperedCountBundle);
  assert.equal(badCount.valid, false);
  assert.equal(badCount.countMatches, false);

  const dupProofBundle = {
    ...sanitizedCap,
    proofs: [sanitizedCap.proofs[0], sanitizedCap.proofs[0]],
  };
  const badDup = verifyProofBundle(dupProofBundle);
  assert.equal(badDup.valid, false);
  assert.ok(badDup.failedIds.includes("safe-1"));

  const memoText = formatChronoMemo({
    year: 2026,
    merkleRoot: sanitizedCap.merkleRoot,
    milestoneCount: 2,
    owner: "dustin",
  });
  const parsedMemo = parseChronoMemo(memoText);
  assert.equal(parsedMemo.merkleRoot, sanitizedCap.merkleRoot);
  assert.equal(parsedMemo.milestoneCount, 2);
  assert.equal(parsedMemo.owner, "dustin");

  const tx = buildSolanaMemoTransaction({ memoText });
  const inspected = inspectSolanaMemoTransaction(tx.unsignedTxBase64);
  assert.equal(inspected.valid, true);
  assert.equal(inspected.parsedMemo.merkleRoot, sanitizedCap.merkleRoot);

  assert.throws(() => inspectSolanaMemoTransaction("not!valid!base64"), /invalid Base64/);
  const txBytes = Buffer.from(tx.unsignedTxBase64, "base64");
  const withTrailing = Buffer.concat([txBytes, Buffer.from([0xaa])]).toString("base64");
  assert.throws(() => inspectSolanaMemoTransaction(withTrailing), /trailing bytes/);

  const server = createArchiveServer({ fetchImpl: async () => new Response("down", { status: 503 }) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await (await fetch(`${baseUrl}/healthz`)).json();
    assert.equal(health.version, "0.5.0");

    const badTxRes = await fetch(`${baseUrl}/api/solana/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unsignedTxBase64: withTrailing }),
    });
    assert.equal(badTxRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("9. v0.4.0 multi-instruction Solana tx (ComputeBudget + Memo), CPI logs, SSRF/schema guards, and HEAD", async () => {
  const cap = buildMerkleCapsule([
    { id: "   ", date: "2026-06-01", title: "Blank ID fallback", repoUrl: "https://127.0.0.1:8080/internal" },
    { id: "ok-2", date: "2026-06-02", title: "Public repo", repoUrl: "https://github.com/atrophes/dev-2026-year-archive" },
  ]);
  assert.equal(cap.milestones[0].id, "m-2026-06-01-1");
  assert.equal(cap.milestones[0].repoUrl, "");
  assert.equal(cap.milestones[1].repoUrl, "https://github.com/atrophes/dev-2026-year-archive");

  const badSchema = verifyProofBundle({ ...cap, schema: "evil/v9" });
  assert.equal(badSchema.valid, false);
  assert.match(badSchema.error, /Unsupported bundle schema/);

  // Build a multi-instruction Solana Legacy tx: [ComputeBudget, MemoSq4g...]
  const payer = decodeBase58(SOLANA_SYSTEM_PROGRAM_ID);
  const computeBudget = decodeBase58("ComputeBudget111111111111111111111111111111");
  const memoProg = decodeBase58(SOLANA_MEMO_V2_PROGRAM_ID);
  const blockhash = new Uint8Array(32).fill(9);
  const memoText = formatChronoMemo({
    year: 2026,
    merkleRoot: cap.merkleRoot,
    milestoneCount: cap.milestoneCount,
    owner: "dustin",
  });
  const memoBytes = new TextEncoder().encode(memoText);
  const cbData = Uint8Array.from([2, 0x40, 0x42, 0x0f, 0]);
  const msg = Buffer.concat([
    Buffer.from([1, 0, 2]), // header: 1 signer, 0 ro signed, 2 ro unsigned
    Buffer.from([3]), // 3 accounts
    Buffer.from(payer),
    Buffer.from(computeBudget),
    Buffer.from(memoProg),
    Buffer.from(blockhash),
    Buffer.from([2]), // 2 instructions
    Buffer.from([1, 0, cbData.length]), // ix0: ComputeBudget
    Buffer.from(cbData),
    Buffer.from([2, 1, 0, memoBytes.length]), // ix1: Memo v2
    Buffer.from(memoBytes),
  ]);
  const multiTx = Buffer.concat([Buffer.from([1]), Buffer.alloc(64, 0), msg]);
  const inspectedMulti = inspectSolanaMemoTransaction(multiTx.toString("base64"));
  assert.equal(inspectedMulti.valid, true);
  assert.equal(inspectedMulti.instructionCount, 2);
  assert.equal(inspectedMulti.memoInstructionIndex, 1);
  assert.equal(inspectedMulti.programId, SOLANA_MEMO_V2_PROGRAM_ID);
  assert.equal(inspectedMulti.parsedMemo.merkleRoot, cap.merkleRoot);

  const multiTrailing = Buffer.concat([multiTx, Buffer.from([0x01])]).toString("base64");
  assert.throws(() => inspectSolanaMemoTransaction(multiTrailing), /trailing bytes/);

  // CPI innerInstructions verification
  const fakeSig = encodeBase58(new Uint8Array(64).fill(5));
  const cpiVerify = await verifySolanaMemoSignature({
    signature: fakeSig,
    expectedMerkleRoot: cap.merkleRoot,
    network: "devnet",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            slot: 99,
            meta: {
              err: null,
              logMessages: [],
              innerInstructions: [{ instructions: [{ program: "spl-memo", parsed: memoText }] }],
            },
            transaction: { message: { instructions: [] } },
          },
        }),
        { status: 200 }
      ),
  });
  assert.equal(cpiVerify.verified, true);
  assert.equal(cpiVerify.parsedMemo.merkleRoot, cap.merkleRoot);

  const server = createArchiveServer({ fetchImpl: async () => new Response("down", { status: 503 }) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const headRes = await fetch(`${baseUrl}/`, { method: "HEAD" });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("x-frame-options"), "DENY");

    const badMdRepo = await fetch(`${baseUrl}/api/export/markdown`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: "dustin", repoUrl: "javascript:alert(1)" }),
    });
    assert.equal(badMdRepo.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("10. v0.5.0 IPv4/IPv6 SSRF guards, selective-disclosure cards, multi-memo priority & Solana bounds", async () => {
  // Extended SSRF protections
  assert.equal(sanitizeHttpsUrl("https://[::ffff:127.0.0.1]/secret"), "");
  assert.equal(sanitizeHttpsUrl("https://[::ffff:169.254.169.254]/latest"), "");
  assert.equal(sanitizeHttpsUrl("https://2130706433/admin"), "");
  assert.equal(sanitizeHttpsUrl("https://0177.0.0.1/admin"), "");
  assert.equal(sanitizeHttpsUrl("https://100.64.0.1/internal"), "");
  assert.equal(sanitizeHttpsUrl("https://localhost./"), "");
  assert.equal(sanitizeHttpsUrl("https://metadata.google.internal/"), "");
  assert.equal(sanitizeHttpsUrl("https://github.com/atrophes/dev-2026-year-archive"), "https://github.com/atrophes/dev-2026-year-archive");

  const cap = buildMerkleCapsule(SAMPLE_2026_MILESTONES, "dustin");
  const card = exportSelectiveProof(cap, cap.milestones[4].id);
  assert.equal(card.schema, "chronocapsule-proof/v1");
  const cardOk = verifySelectiveProofCard(card, cap.merkleRoot);
  assert.equal(cardOk.valid, true);
  assert.equal(cardOk.leafMatches, true);

  const wrongRoot = verifySelectiveProofCard(card, "f".repeat(64));
  assert.equal(wrongRoot.valid, false);
  const tamperedLeaf = verifySelectiveProofCard({ ...card, leafHash: "0".repeat(64) });
  assert.equal(tamperedLeaf.valid, false);
  assert.equal(tamperedLeaf.leafMatches, false);

  const deepSibs = verifyMerkleProof(cap.milestones[0], Array.from({ length: 33 }, () => "a".repeat(64)), cap.merkleRoot);
  assert.equal(deepSibs.valid, false);
  assert.match(deepSibs.error, /maximum depth/);

  // Multi-memo tx: decoy MemoSq4g... at ix0, valid CHRONO2026 MemoSq4g... at ix1
  const payer = decodeBase58(SOLANA_SYSTEM_PROGRAM_ID);
  const memoProg = decodeBase58(SOLANA_MEMO_V2_PROGRAM_ID);
  const blockhash = new Uint8Array(32).fill(3);
  const decoyBytes = new TextEncoder().encode("decoy:not-chrono");
  const memoText = formatChronoMemo({
    year: 2026,
    merkleRoot: cap.merkleRoot,
    milestoneCount: cap.milestoneCount,
    owner: "dustin",
  });
  const memoBytes = new TextEncoder().encode(memoText);
  const multiMemoMsg = Buffer.concat([
    Buffer.from([1, 0, 1]),
    Buffer.from([2]),
    Buffer.from(payer),
    Buffer.from(memoProg),
    Buffer.from(blockhash),
    Buffer.from([2]),
    Buffer.from([1, 1, 0, decoyBytes.length]),
    Buffer.from(decoyBytes),
    Buffer.from([1, 1, 0, memoBytes.length]),
    Buffer.from(memoBytes),
  ]);
  const multiMemoTx = Buffer.concat([Buffer.from([1]), Buffer.alloc(64, 0), multiMemoMsg]);
  const inspected = inspectSolanaMemoTransaction(multiMemoTx.toString("base64"));
  assert.equal(inspected.valid, true);
  assert.equal(inspected.memoInstructionCount, 2);
  assert.equal(inspected.memoInstructionIndex, 1);
  assert.equal(inspected.parsedMemo.merkleRoot, cap.merkleRoot);

  // Reject duplicate account keys in Solana message
  const dupKeyMsg = Buffer.concat([
    Buffer.from([1, 0, 1]),
    Buffer.from([2]),
    Buffer.from(payer),
    Buffer.from(payer),
    Buffer.from(blockhash),
    Buffer.from([1, 1, 1, 0, memoBytes.length]),
    Buffer.from(memoBytes),
  ]);
  const dupKeyTx = Buffer.concat([Buffer.from([1]), Buffer.alloc(64, 0), dupKeyMsg]);
  assert.throws(() => inspectSolanaMemoTransaction(dupKeyTx.toString("base64")), /Duplicate account key/);

  // Reject unformatted substring spoof in verifySolanaMemoSignature
  const fakeSig = encodeBase58(new Uint8Array(64).fill(8));
  const spoofVerify = await verifySolanaMemoSignature({
    signature: fakeSig,
    expectedMerkleRoot: cap.merkleRoot,
    network: "devnet",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            slot: 101,
            meta: { err: null, logMessages: [`Program log: Memo (len 70): "spoof:${cap.merkleRoot}"`] },
            transaction: { message: { instructions: [] } },
          },
        }),
        { status: 200 }
      ),
  });
  assert.equal(spoofVerify.verified, false);
  assert.equal(spoofVerify.reason, "memo_root_mismatch");

  // HTTP tests: /api/selective-proof, /api/verify-selective-proof, HEAD /metrics & /api/sample, static traversal
  const server = createArchiveServer({ fetchImpl: async () => new Response("down", { status: 503 }) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const selRes = await fetch(`${baseUrl}/api/selective-proof`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ milestoneId: cap.milestones[2].id }),
    });
    assert.equal(selRes.status, 200);
    const selCard = await selRes.json();
    assert.equal(selCard.schema, "chronocapsule-proof/v1");

    const verSelRes = await fetch(`${baseUrl}/api/verify-selective-proof`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ card: selCard, expectedMerkleRoot: selCard.merkleRoot }),
    });
    assert.equal(verSelRes.status, 200);
    const verSelJson = await verSelRes.json();
    assert.equal(verSelJson.valid, true);

    const headMetrics = await fetch(`${baseUrl}/metrics`, { method: "HEAD" });
    assert.equal(headMetrics.status, 200);
    const headSample = await fetch(`${baseUrl}/api/sample`, { method: "HEAD" });
    assert.equal(headSample.status, 200);

    const { port } = server.address();
    const travStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path: "/%2e%2e/package.json", method: "GET" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(travStatus, 403);

    const badPctStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path: "/%ZZ", method: "GET" }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(badPctStatus, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("11. Oversized declared request bodies return 413 without hanging", async () => {
  const server = createArchiveServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path: "/api/capsule",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": 1024 * 1024 + 1,
          },
        },
        (res) => {
          res.resume();
          res.once("end", () => resolve(res.statusCode));
        }
      );
      req.once("error", (err) => {
        if (err.code !== "EPIPE" && err.code !== "ECONNRESET") reject(err);
      });
      req.end("{}");
    });
    assert.equal(status, 413);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
