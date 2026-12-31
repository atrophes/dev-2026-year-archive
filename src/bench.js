import { performance } from "node:perf_hooks";

import { buildMerkleCapsule, verifyMerkleProof } from "./merkle_capsule.js";
import { buildSolanaMemoTransaction, formatChronoMemo } from "./solana_anchor.js";
import { SAMPLE_2026_MILESTONES } from "./github_ingest.js";

// Build a 100-milestone 2026 dataset for sustained tree/proof benchmarking
const synthetic100 = Array.from({ length: 100 }, (_, idx) => {
  const base = SAMPLE_2026_MILESTONES[idx % SAMPLE_2026_MILESTONES.length];
  const month = String((idx % 12) + 1).padStart(2, "0");
  const day = String((idx % 28) + 1).padStart(2, "0");
  return {
    ...base,
    id: `bench-${idx + 1}`,
    date: `2026-${month}-${day}`,
    title: `${base.title} #${idx + 1}`,
  };
});

const CAPSULE_ITERS = 300;
const t0 = performance.now();
let lastCapsule = null;
for (let i = 0; i < CAPSULE_ITERS; i += 1) {
  lastCapsule = buildMerkleCapsule(synthetic100, "dustin");
}
const dtCapsuleMs = performance.now() - t0;

const PROOF_ITERS = 5000;
const target = lastCapsule.milestones[42];
const targetProof = lastCapsule.proofs[42];
const t1 = performance.now();
let validCount = 0;
for (let i = 0; i < PROOF_ITERS; i += 1) {
  if (verifyMerkleProof(target, targetProof.siblings, lastCapsule.merkleRoot).valid) {
    validCount += 1;
  }
}
const dtProofMs = performance.now() - t1;

const memoText = formatChronoMemo({
  year: 2026,
  merkleRoot: lastCapsule.merkleRoot,
  milestoneCount: lastCapsule.milestoneCount,
  owner: "dustin",
});
const tx = buildSolanaMemoTransaction({ memoText });

console.log(
  JSON.stringify(
    {
      milestones_per_capsule: lastCapsule.milestoneCount,
      capsules_built: CAPSULE_ITERS,
      capsules_per_sec: Number(((CAPSULE_ITERS / dtCapsuleMs) * 1000).toFixed(1)),
      proofs_verified: validCount,
      proofs_per_sec: Number(((PROOF_ITERS / dtProofMs) * 1000).toFixed(1)),
      merkle_root: lastCapsule.merkleRoot,
      solana_memo_bytes: tx.memoByteLength,
    },
    null,
    2
  )
);
