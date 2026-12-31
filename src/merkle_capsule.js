import crypto from "node:crypto";

export const VALID_CATEGORIES = Object.freeze([
  "shipping",
  "oss",
  "security",
  "writing",
  "learning",
]);

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CONTROL_RE = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

export function sanitizeText(value, maxLen = 280) {
  if (typeof value !== "string") return "";
  return value.replace(CONTROL_RE, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function isDisallowedIpv4Tuple(a, b, c, d) {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

function isDisallowedHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host === "ip6-localhost" ||
    host === "ip6-loopback" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    return true;
  }
  if (host === "::" || host === "::1" || host === "0:0:0:0:0:0:0:0" || host === "0:0:0:0:0:0:0:1") {
    return true;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  const dotted = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (dotted) {
    const parts = dotted.slice(1);
    if (parts.some((p) => p.length > 1 && p.startsWith("0"))) return true;
    return isDisallowedIpv4Tuple(Number(parts[0]), Number(parts[1]), Number(parts[2]), Number(parts[3]));
  }
  if (/^[0-9a-fx.]+$/i.test(host) && host.includes(".")) {
    return true;
  }
  if (host.includes(":")) {
    if (/^(fc|fd)[0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host) || /^ff[0-9a-f]{2}:/i.test(host)) {
      return true;
    }
    const v4MappedDotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(host);
    if (v4MappedDotted) {
      return isDisallowedHost(v4MappedDotted[1]);
    }
    const v4MappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host);
    if (v4MappedHex) {
      const hi = Number.parseInt(v4MappedHex[1], 16);
      const lo = Number.parseInt(v4MappedHex[2], 16);
      return isDisallowedIpv4Tuple((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
    }
    if (host.startsWith("64:ff9b:") || host.startsWith("::ffff:")) {
      return true;
    }
  }
  return false;
}

export function sanitizeHttpsUrl(value, maxLen = 200) {
  const raw = sanitizeText(value || "", maxLen);
  if (!raw) return "";
  try {
    const parsedUrl = new URL(raw);
    if (
      parsedUrl.protocol === "https:" &&
      !parsedUrl.username &&
      !parsedUrl.password &&
      parsedUrl.hostname &&
      !isDisallowedHost(parsedUrl.hostname)
    ) {
      return parsedUrl.toString();
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * Deterministic canonical JSON serialization with sorted object keys.
 * Ensures identical hashes across runtimes and insertion orders.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  const parts = [];
  for (const key of keys) {
    if (value[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  }
  return `{${parts.join(",")}}`;
}

export function sha256Hex(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function hashLeaf(milestone) {
  return sha256Hex(`CHRONO2026:LEAF:${canonicalJson(milestone)}`);
}

function hashPair(leftHex, rightHex) {
  const ordered = leftHex <= rightHex ? [leftHex, rightHex] : [rightHex, leftHex];
  return sha256Hex(`CHRONO2026:NODE:${ordered[0]}:${ordered[1]}`);
}

export function normalizeMilestone(raw, index = 0) {
  if (!raw || typeof raw !== "object") {
    throw new Error(`Milestone at index ${index} must be an object`);
  }
  const title = sanitizeText(raw.title, 140);
  if (!title) {
    throw new Error(`Milestone at index ${index} is missing a title`);
  }
  const dateStr = typeof raw.date === "string" ? raw.date.trim() : "";
  const m = DATE_RE.exec(dateStr);
  if (!m) {
    throw new Error(`Milestone "${title}" has invalid date "${dateStr}" (expected YYYY-MM-DD)`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Milestone "${title}" has non-existent calendar date "${dateStr}"`);
  }

  const rawCategory = sanitizeText(raw.category || "shipping", 32).toLowerCase();
  const category = VALID_CATEGORIES.includes(rawCategory) ? rawCategory : "shipping";

  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map((t) => sanitizeText(String(t), 28).toLowerCase()).filter(Boolean))].slice(0, 6)
    : [];

  const impact = Number.isFinite(Number(raw.impact))
    ? Math.max(1, Math.min(10, Math.round(Number(raw.impact))))
    : 5;

  const safeRepoUrl = sanitizeHttpsUrl(raw.repoUrl || "", 200);
  const id = sanitizeText(raw.id || "", 64) || `m-${dateStr}-${index + 1}`;

  return {
    id,
    date: dateStr,
    title,
    category,
    summary: sanitizeText(raw.summary || "", 400),
    impact,
    tags,
    repoUrl: safeRepoUrl,
  };
}

export function normalizeMilestones(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new Error("At least one 2026 milestone is required");
  }
  if (rawList.length > 500) {
    throw new Error("Maximum 500 milestones per capsule");
  }
  const normalized = rawList.map((item, idx) => normalizeMilestone(item, idx));
  const seenIds = new Set();
  for (const item of normalized) {
    if (seenIds.has(item.id)) {
      throw new Error(`Duplicate milestone id "${item.id}"`);
    }
    seenIds.add(item.id);
  }
  normalized.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return normalized;
}

export function computeArchiveMetrics(milestones) {
  const monthlyCounts = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    label: new Date(Date.UTC(2026, idx, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
    count: 0,
    impactSum: 0,
  }));
  const categoryCounts = Object.fromEntries(VALID_CATEGORIES.map((c) => [c, 0]));
  const tagCounts = new Map();
  let totalImpact = 0;

  for (const item of milestones) {
    const monthIdx = Number(item.date.slice(5, 7)) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      monthlyCounts[monthIdx].count += 1;
      monthlyCounts[monthIdx].impactSum += item.impact;
    }
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
    totalImpact += item.impact;
    for (const tag of item.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }

  let activeMonths = 0;
  let longestStreakMonths = 0;
  let currentStreak = 0;
  let peakMonth = monthlyCounts[0];

  for (const m of monthlyCounts) {
    if (m.count > 0) {
      activeMonths += 1;
      currentStreak += 1;
      if (currentStreak > longestStreakMonths) longestStreakMonths = currentStreak;
    } else {
      currentStreak = 0;
    }
    if (m.impactSum > peakMonth.impactSum || (m.impactSum === peakMonth.impactSum && m.count > peakMonth.count)) {
      peakMonth = m;
    }
  }

  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([tag, count]) => ({ tag, count }));

  const topMilestones = [...milestones]
    .sort((a, b) => b.impact - a.impact || b.date.localeCompare(a.date))
    .slice(0, 4);

  const quarterlyCounts = [0, 1, 2, 3].map((qIdx) => {
    const slice = monthlyCounts.slice(qIdx * 3, qIdx * 3 + 3);
    const count = slice.reduce((acc, m) => acc + m.count, 0);
    const impactSum = slice.reduce((acc, m) => acc + m.impactSum, 0);
    return {
      quarter: `Q${qIdx + 1}`,
      count,
      impactSum,
      sharePct: Number(((count / milestones.length) * 100).toFixed(1)),
    };
  });

  return {
    totalMilestones: milestones.length,
    totalImpact,
    averageImpact: Number((totalImpact / milestones.length).toFixed(2)),
    activeMonths,
    longestStreakMonths,
    peakMonth,
    quarterlyCounts,
    monthlyCounts,
    categoryCounts,
    topTags,
    topMilestones,
  };
}

/**
 * Builds a deterministic sorted-pair SHA-256 Merkle tree and inclusion proofs
 * for every normalized milestone in the archive.
 */
export function buildMerkleCapsule(rawList, ownerHandle = "dustin") {
  const milestones = normalizeMilestones(rawList);
  const leaves = milestones.map((m) => hashLeaf(m));
  const layers = [leaves];

  let current = leaves;
  while (current.length > 1) {
    const next = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      next.push(hashPair(left, right));
    }
    layers.push(next);
    current = next;
  }

  const merkleRoot = current[0];
  const proofs = milestones.map((m, idx) => {
    const siblings = [];
    let cursor = idx;
    for (let level = 0; level < layers.length - 1; level += 1) {
      const layer = layers[level];
      const isRight = cursor % 2 === 1;
      const siblingIdx = isRight ? cursor - 1 : Math.min(cursor + 1, layer.length - 1);
      siblings.push(layer[siblingIdx]);
      cursor = Math.floor(cursor / 2);
    }
    return {
      milestoneId: m.id,
      leafHash: leaves[idx],
      siblings,
    };
  });

  const metrics = computeArchiveMetrics(milestones);
  return {
    schema: "chronocapsule-2026/v1",
    year: 2026,
    owner: sanitizeText(ownerHandle || "dustin", 64) || "dustin",
    merkleRoot,
    milestoneCount: milestones.length,
    milestones,
    proofs,
    metrics,
  };
}

export function verifyMerkleProof(milestone, siblings, expectedRoot) {
  if (!milestone || !Array.isArray(siblings) || typeof expectedRoot !== "string" || !/^[0-9a-f]{64}$/.test(expectedRoot)) {
    return { valid: false, computedRoot: "", leafHash: "", error: "Invalid proof payload" };
  }
  if (siblings.length > 32) {
    return { valid: false, computedRoot: "", leafHash: "", error: "Merkle proof exceeds maximum depth" };
  }
  let normalized;
  try {
    normalized = normalizeMilestone(milestone);
  } catch (err) {
    return { valid: false, computedRoot: "", leafHash: "", error: err.message };
  }
  const leafHash = hashLeaf(normalized);
  let acc = leafHash;
  for (const sib of siblings) {
    if (typeof sib !== "string" || !/^[0-9a-f]{64}$/.test(sib)) {
      return { valid: false, computedRoot: "", leafHash, error: "Invalid sibling hash" };
    }
    acc = hashPair(acc, sib);
  }
  return {
    valid: acc === expectedRoot,
    computedRoot: acc,
    leafHash,
  };
}

/**
 * Exports a compact selective-disclosure proof card for a single milestone so
 * callers can verify one 2026 achievement against a sealed Merkle root without
 * exposing the rest of the archive.
 */
export function exportSelectiveProof(capsule, milestoneId) {
  if (!capsule || typeof capsule !== "object" || !Array.isArray(capsule.milestones) || !Array.isArray(capsule.proofs)) {
    throw new Error("Valid sealed capsule is required");
  }
  const targetId = sanitizeText(milestoneId || "", 64);
  if (!targetId) {
    throw new Error("milestoneId is required");
  }
  const milestone = capsule.milestones.find((m) => m.id === targetId);
  const proof = capsule.proofs.find((p) => p.milestoneId === targetId);
  if (!milestone || !proof) {
    throw new Error(`Milestone "${targetId}" not found in capsule`);
  }
  return {
    schema: "chronocapsule-proof/v1",
    year: capsule.year || 2026,
    owner: capsule.owner || "dustin",
    merkleRoot: capsule.merkleRoot,
    milestoneCount: capsule.milestoneCount ?? capsule.milestones.length,
    milestone,
    leafHash: proof.leafHash,
    siblings: proof.siblings,
  };
}

export function verifySelectiveProofCard(card, expectedMerkleRoot = undefined) {
  if (!card || typeof card !== "object" || Array.isArray(card)) {
    return { valid: false, error: "Selective proof card must be a JSON object" };
  }
  if (card.schema !== "chronocapsule-proof/v1") {
    return { valid: false, error: `Unsupported selective proof schema "${card.schema ?? ""}"` };
  }
  if (typeof card.merkleRoot !== "string" || !/^[0-9a-f]{64}$/.test(card.merkleRoot)) {
    return { valid: false, error: "Invalid or missing merkleRoot" };
  }
  if (expectedMerkleRoot !== undefined && expectedMerkleRoot !== null && expectedMerkleRoot !== "") {
    if (typeof expectedMerkleRoot !== "string" || !/^[0-9a-f]{64}$/.test(expectedMerkleRoot)) {
      return { valid: false, error: "Invalid expectedMerkleRoot" };
    }
    if (card.merkleRoot !== expectedMerkleRoot) {
      return {
        valid: false,
        error: "Selective proof root does not match expectedMerkleRoot",
        merkleRoot: card.merkleRoot,
        expectedMerkleRoot,
      };
    }
  }
  const proofRes = verifyMerkleProof(card.milestone, card.siblings, card.merkleRoot);
  const leafMatches = card.leafHash === undefined || card.leafHash === proofRes.leafHash;
  return {
    valid: proofRes.valid && leafMatches,
    schema: card.schema,
    owner: typeof card.owner === "string" ? card.owner : "",
    milestoneId: card.milestone?.id || "",
    merkleRoot: card.merkleRoot,
    computedRoot: proofRes.computedRoot,
    leafHash: proofRes.leafHash,
    leafMatches,
    error: !proofRes.valid ? proofRes.error || "Merkle proof verification failed" : leafMatches ? undefined : "leafHash mismatch",
  };
}

/**
 * Verifies an entire exported ChronoCapsule JSON bundle by rebuilding the Merkle tree
 * from its milestones and validating every inclusion proof against the sealed root.
 */
export function verifyProofBundle(bundle) {
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
    return { valid: false, error: "Bundle must be a JSON object", verifiedCount: 0, failedIds: [] };
  }
  if (bundle.schema !== undefined && bundle.schema !== "chronocapsule-2026/v1") {
    return { valid: false, error: `Unsupported bundle schema "${bundle.schema}"`, verifiedCount: 0, failedIds: [] };
  }
  const expectedRoot = typeof bundle.merkleRoot === "string" ? bundle.merkleRoot : "";
  if (!/^[0-9a-f]{64}$/.test(expectedRoot)) {
    return { valid: false, error: "Invalid or missing merkleRoot", verifiedCount: 0, failedIds: [] };
  }
  if (!Array.isArray(bundle.milestones) || !Array.isArray(bundle.proofs)) {
    return { valid: false, error: "Bundle must include milestones and proofs arrays", verifiedCount: 0, failedIds: [] };
  }
  let rebuilt;
  try {
    rebuilt = buildMerkleCapsule(bundle.milestones, bundle.owner || "dustin");
  } catch (err) {
    return { valid: false, error: err.message, verifiedCount: 0, failedIds: [] };
  }

  const proofById = new Map();
  const duplicateProofIds = [];
  for (const p of bundle.proofs) {
    if (!p || typeof p.milestoneId !== "string") continue;
    if (proofById.has(p.milestoneId)) {
      duplicateProofIds.push(p.milestoneId);
      continue;
    }
    proofById.set(p.milestoneId, p);
  }

  const failedIds = [...duplicateProofIds];
  let verifiedCount = 0;
  for (const m of rebuilt.milestones) {
    const p = proofById.get(m.id);
    if (!p) {
      failedIds.push(m.id);
      continue;
    }
    const res = verifyMerkleProof(m, p.siblings, expectedRoot);
    if (res.valid && res.leafHash === p.leafHash) {
      verifiedCount += 1;
    } else {
      failedIds.push(m.id);
    }
  }

  const rootMatches = rebuilt.merkleRoot === expectedRoot;
  const countMatches =
    bundle.proofs.length === rebuilt.milestones.length &&
    (bundle.milestoneCount === undefined || bundle.milestoneCount === rebuilt.milestones.length);
  return {
    valid: rootMatches && countMatches && failedIds.length === 0,
    rootMatches,
    countMatches,
    expectedRoot,
    computedRoot: rebuilt.merkleRoot,
    milestoneCount: rebuilt.milestones.length,
    verifiedCount,
    failedIds: [...new Set(failedIds)],
  };
}
