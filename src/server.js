import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildMerkleCapsule,
  exportSelectiveProof,
  sanitizeHttpsUrl,
  verifyMerkleProof,
  verifyProofBundle,
  verifySelectiveProofCard,
} from "./merkle_capsule.js";
import {
  buildSolanaMemoTransaction,
  fetchLatestSolanaBlockhash,
  formatChronoMemo,
  inspectSolanaMemoTransaction,
  verifySolanaMemoSignature,
} from "./solana_anchor.js";
import { synthesizeWithGemini } from "./gemini_synthesizer.js";
import { fetchPublicGitHubMilestones, SAMPLE_2026_MILESTONES } from "./github_ingest.js";
import { renderDevToMarkdown, renderPrometheusMetrics, renderStandaloneHtml } from "./exporter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

export const SECURITY_HEADERS = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
});

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
});

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    ...extraHeaders,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendHeadJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end();
}

function sendText(res, statusCode, contentType, text) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

class HttpRequestError extends Error {
  constructor(statusCode, message, closeConnection = false) {
    super(message);
    this.statusCode = statusCode;
    this.closeConnection = closeConnection;
  }
}

async function readJsonBody(req) {
  const te = String(req.headers["transfer-encoding"] || "").toLowerCase();
  if (te.includes("chunked")) {
    throw new HttpRequestError(400, "Chunked transfer-encoding is not supported", true);
  }
  const clHeader = req.headers["content-length"];
  if (clHeader !== undefined) {
    const cl = Number(clHeader);
    if (!Number.isFinite(cl) || cl < 0) {
      throw new HttpRequestError(400, "Invalid Content-Length header", true);
    }
    if (cl > MAX_BODY_BYTES) {
      // Drain the rejected body so Node can flush the 413 before closing.
      req.resume();
      throw new HttpRequestError(413, "Request payload exceeds 1 MiB limit", true);
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        req.pause();
        reject(new HttpRequestError(413, "Request payload exceeds 1 MiB limit", true));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new HttpRequestError(400, "Request body must be a JSON object"));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new HttpRequestError(400, "Malformed JSON payload", true));
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(new HttpRequestError(400, err.message || "Request stream error", true));
    });
  });
}

export function createArchiveServer({ fetchImpl = globalThis.fetch } = {}) {
  const stats = {
    httpRequests: 0,
    capsulesBuilt: 0,
    milestonesIndexed: 0,
    proofsVerified: 0,
    solanaTxBuilt: 0,
    synthesesRun: 0,
    bundlesVerified: 0,
  };

  async function buildFullBundle(body) {
    if (body.milestones !== undefined && (!Array.isArray(body.milestones) || body.milestones.length === 0)) {
      throw new HttpRequestError(400, "milestones must be a non-empty array when provided");
    }
    const rawMilestones = Array.isArray(body.milestones) ? body.milestones : SAMPLE_2026_MILESTONES;
    const owner = typeof body.owner === "string" ? body.owner : "dustin";
    const capsule = buildMerkleCapsule(rawMilestones, owner);
    stats.capsulesBuilt += 1;
    stats.milestonesIndexed += capsule.milestoneCount;

    const memoText = formatChronoMemo({
      year: capsule.year,
      merkleRoot: capsule.merkleRoot,
      milestoneCount: capsule.milestoneCount,
      owner: capsule.owner,
    });
    const anchor = buildSolanaMemoTransaction({
      feePayer: typeof body.feePayer === "string" && body.feePayer.trim() ? body.feePayer.trim() : undefined,
      recentBlockhash:
        typeof body.recentBlockhash === "string" && body.recentBlockhash.trim()
          ? body.recentBlockhash.trim()
          : undefined,
      memoText,
    });
    stats.solanaTxBuilt += 1;

    const geminiApiKey = typeof body.geminiApiKey === "string" ? body.geminiApiKey : "";
    let synthesis;
    let synthesisWarning = "";
    try {
      synthesis = await synthesizeWithGemini(capsule, { apiKey: geminiApiKey, fetchImpl });
    } catch (err) {
      synthesis = await synthesizeWithGemini(capsule, { apiKey: "", fetchImpl });
      synthesisWarning = `Gemini fallback used: ${err.message}`;
    }
    stats.synthesesRun += 1;

    return { capsule, anchor, synthesis, synthesisWarning };
  }

  const server = http.createServer(async (req, res) => {
    stats.httpRequests += 1;
    const rawReqPath = String(req.url || "/").split("?")[0];
    let reqUrl;
    try {
      reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    } catch {
      sendJson(res, 400, { error: "Malformed request URL" }, { Connection: "close" });
      return;
    }
    const pathname = reqUrl.pathname;

    try {
      if ((req.method === "GET" || req.method === "HEAD") && pathname === "/healthz") {
        const payload = { ok: true, service: "chronocapsule-2026", version: "0.5.0" };
        if (req.method === "HEAD") {
          sendHeadJson(res, 200, payload);
          return;
        }
        sendJson(res, 200, payload);
        return;
      }

      if ((req.method === "GET" || req.method === "HEAD") && pathname === "/metrics") {
        const metricsBody = renderPrometheusMetrics(stats);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
          "Content-Length": Buffer.byteLength(metricsBody),
        });
        res.end(req.method === "HEAD" ? undefined : metricsBody);
        return;
      }

      if ((req.method === "GET" || req.method === "HEAD") && pathname === "/api/sample") {
        const bundle = await buildFullBundle({ milestones: SAMPLE_2026_MILESTONES, owner: "dustin" });
        if (req.method === "HEAD") {
          sendHeadJson(res, 200, bundle);
          return;
        }
        sendJson(res, 200, bundle);
        return;
      }

      if (req.method === "POST" && pathname === "/api/capsule") {
        const body = await readJsonBody(req);
        const bundle = await buildFullBundle(body);
        sendJson(res, 200, bundle);
        return;
      }

      if (req.method === "POST" && pathname === "/api/verify-proof") {
        const body = await readJsonBody(req);
        const result = verifyMerkleProof(body.milestone, body.siblings, body.merkleRoot);
        stats.proofsVerified += 1;
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/verify-bundle") {
        const body = await readJsonBody(req);
        const bundleTarget = body.capsule && typeof body.capsule === "object" ? body.capsule : body;
        const result = verifyProofBundle(bundleTarget);
        stats.bundlesVerified += 1;
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/selective-proof") {
        const body = await readJsonBody(req);
        const rawMilestones =
          Array.isArray(body.milestones) && body.milestones.length > 0 ? body.milestones : SAMPLE_2026_MILESTONES;
        const owner = typeof body.owner === "string" ? body.owner : "dustin";
        const capsule = buildMerkleCapsule(rawMilestones, owner);
        const card = exportSelectiveProof(capsule, body.milestoneId || capsule.milestones[0]?.id);
        sendJson(res, 200, card);
        return;
      }

      if (req.method === "POST" && pathname === "/api/verify-selective-proof") {
        const body = await readJsonBody(req);
        const cardTarget = body.card && typeof body.card === "object" ? body.card : body;
        const result = verifySelectiveProofCard(cardTarget, body.expectedMerkleRoot);
        stats.proofsVerified += 1;
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/solana/prepare") {
        const body = await readJsonBody(req);
        const capsule = buildMerkleCapsule(
          Array.isArray(body.milestones) && body.milestones.length > 0 ? body.milestones : SAMPLE_2026_MILESTONES,
          typeof body.owner === "string" ? body.owner : "dustin"
        );
        const network = body.network === "mainnet-beta" ? "mainnet-beta" : "devnet";
        let blockhashInfo = null;
        let rpcWarning = "";
        if (body.fetchLiveBlockhash !== false) {
          try {
            blockhashInfo = await fetchLatestSolanaBlockhash({ network, fetchImpl });
          } catch (err) {
            rpcWarning = `Offline blockhash placeholder used: ${err.message}`;
          }
        }
        const memoText = formatChronoMemo({
          year: capsule.year,
          merkleRoot: capsule.merkleRoot,
          milestoneCount: capsule.milestoneCount,
          owner: capsule.owner,
        });
        const tx = buildSolanaMemoTransaction({
          feePayer: typeof body.feePayer === "string" && body.feePayer.trim() ? body.feePayer.trim() : undefined,
          recentBlockhash: blockhashInfo?.blockhash,
          memoText,
        });
        stats.solanaTxBuilt += 1;
        sendJson(res, 200, {
          network,
          merkleRoot: capsule.merkleRoot,
          liveBlockhash: Boolean(blockhashInfo),
          slot: blockhashInfo?.slot ?? null,
          rpcWarning,
          transaction: tx,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/solana/inspect") {
        const body = await readJsonBody(req);
        const result = inspectSolanaMemoTransaction(body.unsignedTxBase64);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/solana/verify") {
        const body = await readJsonBody(req);
        const network = body.network === "mainnet-beta" ? "mainnet-beta" : "devnet";
        const result = await verifySolanaMemoSignature({
          signature: body.signature,
          expectedMerkleRoot: body.merkleRoot,
          network,
          fetchImpl,
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/github/import") {
        const body = await readJsonBody(req);
        const milestones = await fetchPublicGitHubMilestones(body.username, { fetchImpl });
        if (milestones.length === 0) {
          sendJson(res, 200, { username: body.username, milestones: [], warning: "No public events found" });
          return;
        }
        const bundle = await buildFullBundle({ milestones, owner: body.username });
        sendJson(res, 200, bundle);
        return;
      }

      if (req.method === "POST" && pathname === "/api/export/html") {
        const body = await readJsonBody(req);
        const bundle = await buildFullBundle(body);
        const html = renderStandaloneHtml(bundle.capsule, bundle.synthesis, bundle.anchor);
        sendText(res, 200, "text/html; charset=utf-8", html);
        return;
      }

      if (req.method === "POST" && pathname === "/api/export/markdown") {
        const body = await readJsonBody(req);
        let safeRepoUrl;
        if (body.repoUrl !== undefined) {
          if (typeof body.repoUrl !== "string") {
            throw new HttpRequestError(400, "repoUrl must be a string");
          }
          if (body.repoUrl.trim()) {
            safeRepoUrl = sanitizeHttpsUrl(body.repoUrl, 240);
            if (!safeRepoUrl) {
              throw new HttpRequestError(400, "repoUrl must be a public https:// URL without credentials");
            }
          }
        }
        const bundle = await buildFullBundle(body);
        const mode = body.mode === "goals2027" ? "goals2027" : "archive";
        const md = renderDevToMarkdown(bundle.capsule, bundle.synthesis, bundle.anchor, {
          repoUrl: safeRepoUrl,
          mode,
        });
        sendText(res, 200, "text/markdown; charset=utf-8", md);
        return;
      }

      if (req.method === "GET" || req.method === "HEAD") {
        if (rawReqPath.includes("\\") || pathname.includes("\\") || /%00|%2e%2e/i.test(rawReqPath) || /%00|%2e%2e/i.test(pathname)) {
          sendJson(res, 403, { error: "Forbidden path" });
          return;
        }
        let decodedPath;
        try {
          decodedPath = decodeURIComponent(rawReqPath);
        } catch {
          sendJson(res, 400, { error: "Malformed percent-encoding in path" }, { Connection: "close" });
          return;
        }
        if (decodedPath.includes("\0") || decodedPath.includes("\\")) {
          sendJson(res, 403, { error: "Forbidden path" });
          return;
        }
        const rel = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
        const resolved = path.resolve(PUBLIC_DIR, rel);
        const publicRoot = fs.realpathSync(PUBLIC_DIR);
        if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, "index.html")) {
          sendJson(res, 403, { error: "Forbidden path" });
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const realTarget = fs.realpathSync(resolved);
          if (!realTarget.startsWith(publicRoot + path.sep)) {
            sendJson(res, 403, { error: "Forbidden symlink path" });
            return;
          }
          const ext = path.extname(realTarget);
          const content = fs.readFileSync(realTarget);
          res.writeHead(200, {
            ...SECURITY_HEADERS,
            "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
            "Content-Length": content.length,
          });
          res.end(req.method === "HEAD" ? undefined : content);
          return;
        }
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const status = err instanceof HttpRequestError ? err.statusCode : 400;
      const extraHeaders = err instanceof HttpRequestError && err.closeConnection ? { Connection: "close" } : {};
      sendJson(res, status, { error: err?.message || "Bad request" }, extraHeaders);
    }
  });

  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8788);
  const host = process.env.HOST || "127.0.0.1";
  const server = createArchiveServer();
  server.listen(port, host, () => {
    console.log(`ChronoCapsule 2026 listening on http://${host}:${port}`);
  });
}
