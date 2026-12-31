import { buildMerkleCapsule, verifyMerkleProof } from "./merkle_capsule.js";
import { buildSolanaMemoTransaction, formatChronoMemo } from "./solana_anchor.js";
import { synthesizeOffline } from "./gemini_synthesizer.js";
import { SAMPLE_2026_MILESTONES } from "./github_ingest.js";

const capsule = buildMerkleCapsule(SAMPLE_2026_MILESTONES, "dustin");
const memoText = formatChronoMemo({
  year: capsule.year,
  merkleRoot: capsule.merkleRoot,
  milestoneCount: capsule.milestoneCount,
  owner: capsule.owner,
});
const anchor = buildSolanaMemoTransaction({ memoText });
const synthesis = synthesizeOffline(capsule);
const sampleProof = verifyMerkleProof(
  capsule.milestones[0],
  capsule.proofs[0].siblings,
  capsule.merkleRoot
);

console.log(
  JSON.stringify(
    {
      owner: capsule.owner,
      milestones: capsule.milestoneCount,
      active_months: capsule.metrics.activeMonths,
      longest_streak_months: capsule.metrics.longestStreakMonths,
      merkle_root: capsule.merkleRoot,
      first_proof_valid: sampleProof.valid,
      solana_program: anchor.programId,
      solana_memo_bytes: anchor.memoByteLength,
      synthesis_provider: synthesis.provider,
      headline: synthesis.headline,
    },
    null,
    2
  )
);
