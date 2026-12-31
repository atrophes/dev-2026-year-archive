export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeMdInline(str) {
  return String(str ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "'")
    .trim();
}

export function renderHeatmapSvg(monthlyCounts) {
  const width = 620;
  const height = 132;
  const padX = 16;
  const barW = 40;
  const gap = 10;
  const maxImpact = Math.max(1, ...monthlyCounts.map((m) => m.impactSum));

  const rects = monthlyCounts
    .map((m, idx) => {
      const x = padX + idx * (barW + gap);
      const barH = m.impactSum === 0 ? 6 : Math.max(14, Math.round((m.impactSum / maxImpact) * 76));
      const y = 92 - barH;
      const opacity = m.count === 0 ? "0.22" : (0.45 + 0.55 * (m.impactSum / maxImpact)).toFixed(2);
      return (
        `<g>` +
        `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="6" fill="#38bdf8" fill-opacity="${opacity}"/>` +
        `<text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="11" fill="#e2e8f0">${m.count}</text>` +
        `<text x="${x + barW / 2}" y="114" text-anchor="middle" font-size="11" fill="#94a3b8">${escapeHtml(m.label)}</text>` +
        `</g>`
      );
    })
    .join("");

  return (
    `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="2026 Monthly Milestone Impact Chart" ` +
    `xmlns="http://www.w3.org/2000/svg">${rects}</svg>`
  );
}

/**
 * Generates a 100% self-contained, zero-network HTML snapshot of the user's 2026 archive.
 */
export function renderStandaloneHtml(capsule, synthesis, anchor) {
  const svg = renderHeatmapSvg(capsule.metrics.monthlyCounts);
  const rows = capsule.milestones
    .map((m, idx) => {
      const proof = capsule.proofs[idx];
      const repoHtml = m.repoUrl
        ? ` <a class="repo-link" href="${escapeHtml(m.repoUrl)}" rel="noopener noreferrer" target="_blank">repo</a>`
        : "";
      return (
        `<tr>` +
        `<td>${escapeHtml(m.date)}</td>` +
        `<td><span class="pill">${escapeHtml(m.category)}</span></td>` +
        `<td><strong>${escapeHtml(m.title)}</strong>${repoHtml}<div class="sub">${escapeHtml(m.summary)}</div></td>` +
        `<td>${escapeHtml(String(m.impact))}/10</td>` +
        `<td class="mono">${escapeHtml((proof?.leafHash || "").slice(0, 14))}…</td>` +
        `</tr>`
      );
    })
    .join("\n");

  const quartersHtml = (capsule.metrics.quarterlyCounts || [])
    .map(
      (q) =>
        `<div class="stat"><div class="v">${escapeHtml(String(q.count))}</div><div class="k">${escapeHtml(q.quarter)} · ${escapeHtml(String(q.impactSum))} pts (${escapeHtml(String(q.sharePct))}%)</div></div>`
    )
    .join("");
  const themesHtml = (synthesis?.dominantThemes || [])
    .map((t) => `<li>${escapeHtml(t)}</li>`)
    .join("");
  const goalsHtml = (synthesis?.goals2027 || [])
    .map((g) => `<li>${escapeHtml(g)}</li>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(capsule.owner)} — 2026 Engineering Time Capsule</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; padding: 28px 18px; line-height: 1.5; }
  .wrap { max-width: 920px; margin: 0 auto; }
  .card { background: #111827; border: 1px solid #1e293b; border-radius: 12px; padding: 20px; margin-bottom: 18px; }
  h1, h2 { margin: 0 0 10px; color: #f8fafc; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #7dd3fc; word-break: break-all; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin: 14px 0; }
  .stat { background: #0f172a; border: 1px solid #1e293b; border-radius: 10px; padding: 12px; }
  .stat .v { font-size: 22px; font-weight: 700; color: #38bdf8; }
  .stat .k { font-size: 12px; color: #94a3b8; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #1e293b; color: #7dd3fc; font-size: 12px; text-transform: uppercase; }
  .repo-link { font-size: 12px; color: #38bdf8; text-decoration: none; margin-left: 6px; }
  .sub { font-size: 13px; color: #94a3b8; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #1e293b; vertical-align: top; }
  th { color: #94a3b8; font-weight: 600; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>${escapeHtml(synthesis?.headline || `${capsule.owner}'s 2026 Time Capsule`)}</h1>
    <p>${escapeHtml(synthesis?.executiveSummary || "")}</p>
    <div class="grid">
      <div class="stat"><div class="v">${escapeHtml(String(capsule.metrics.totalMilestones))}</div><div class="k">2026 Milestones</div></div>
      <div class="stat"><div class="v">${escapeHtml(String(capsule.metrics.activeMonths))}/12</div><div class="k">Active Months</div></div>
      <div class="stat"><div class="v">${escapeHtml(String(capsule.metrics.longestStreakMonths))}m</div><div class="k">Longest Streak</div></div>
      <div class="stat"><div class="v">${escapeHtml(String(capsule.metrics.averageImpact))}/10</div><div class="k">Avg Impact</div></div>
    </div>
    <div>${svg}</div>
    <div class="grid">${quartersHtml}</div>
  </div>
  <div class="card">
    <h2>Cryptographic Seal &amp; Solana Memo v2 Anchor</h2>
    <p class="mono">Merkle Root: ${escapeHtml(capsule.merkleRoot)}</p>
    <p class="mono">Solana Memo: ${escapeHtml(anchor?.memoText || "")}</p>
    <p class="mono">Memo Program: ${escapeHtml(anchor?.programId || "")}</p>
  </div>
  <div class="card">
    <h2>Themes &amp; 2027 Carry-Forward Goals</h2>
    <ul>${themesHtml}</ul>
    <h3>2027 Targets</h3>
    <ul>${goalsHtml}</ul>
  </div>
  <div class="card">
    <h2>Verified 2026 Milestone Ledger</h2>
    <table>
      <thead><tr><th>Date</th><th>Category</th><th>Milestone</th><th>Impact</th><th>Leaf Hash</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
</div>
</body>
</html>`;
}

export function renderDevToMarkdown(
  capsule,
  synthesis,
  anchor,
  { repoUrl = "https://github.com/atrophes/dev-2026-year-archive", mode = "archive" } = {}
) {
  const safeRepo = sanitizeMdInline(repoUrl);
  const topLines = capsule.milestones
    .slice()
    .sort((a, b) => b.impact - a.impact || a.date.localeCompare(b.date))
    .slice(0, 6)
    .map(
      (m) =>
        `| ${sanitizeMdInline(m.date)} | ${sanitizeMdInline(m.category)} | ${sanitizeMdInline(m.title)} | ${m.impact}/10 |`
    )
    .join("\n");

  const themes = (synthesis?.dominantThemes || [])
    .map((t) => `- ${sanitizeMdInline(t)}`)
    .join("\n");
  const goals = (synthesis?.goals2027 || [])
    .map((g) => `- ${sanitizeMdInline(g)}`)
    .join("\n");
  const quarterRows = (capsule.metrics.quarterlyCounts || [])
    .map((q) => `| ${sanitizeMdInline(q.quarter)} | ${q.count} | ${q.impactSum} | ${q.sharePct}% |`)
    .join("\n");

  if (mode === "goals2027") {
    return `---
title: "My 2027 Engineering Roadmap, Anchored to a Merkle-Verified 2026 Archive"
published: false
tags: devchallenge, newyearchallenge, goals, career
---

*This is a submission for the [DEV New Year Challenge: Goals for 2027](https://dev.to/challenges/new-year-2026-12-30)*

## Looking Back at 2026 (Verified Baseline)
${sanitizeMdInline(synthesis?.executiveSummary || "A measurable 2026 engineering baseline sealed with SHA-256 Merkle proofs.")}

| Quarter | Milestones | Impact Sum | Share |
| :--- | :---: | :---: | :---: |
${quarterRows}

- **SHA-2026 Merkle Baseline Root:** \`${sanitizeMdInline(capsule.merkleRoot)}\`
- **Solana SPL Memo v2 Anchor:** \`${sanitizeMdInline(anchor?.memoText || "")}\`

## My Core 2027 Engineering Goals
${goals}

### Quarterly 2027 Execution Plan
- **Q1 2027 — Ship & Submit:** Convert top 2026 prototypes into production-tested, zero-dependency open-source releases and publish benchmarked tutorials.
- **Q2 2027 — Formalize & Harden:** Expand property-based and fuzz verification suites across security, policy-firewall, and consensus tooling.
- **Q3 2027 — Scale Community & Audits:** Run public benchmark suites and peer security reviews with reproducible CI telemetry.
- **Q4 2027 — Seal the 2027 Capsule:** Anchor each quarterly milestone Merkle root on Solana Devnet/Mainnet so 2027 progress is independently auditable.

## Open-Source Companion Tool
${safeRepo}
`;
  }

  return `---
title: "ChronoCapsule 2026: A Verifiable Local-First Year-in-Review Powered by Solana Memo v2 & Gemini"
published: false
tags: devchallenge, newyearchallenge, solana, gemini
---

*This is a submission for the [DEV New Year Challenge: Build Your 2026 Archive](https://dev.to/challenges/new-year-2026-12-30)*

## What I Built
${sanitizeMdInline(synthesis?.executiveSummary || "A local-first 2026 engineering time capsule with cryptographic Merkle proofs.")}

- **Total Milestones Logged:** ${capsule.metrics.totalMilestones} across ${capsule.metrics.activeMonths}/12 months (longest streak: ${capsule.metrics.longestStreakMonths} months, peak: ${sanitizeMdInline(capsule.metrics.peakMonth.label)})
- **SHA-256 Merkle Root:** \`${sanitizeMdInline(capsule.merkleRoot)}\`
- **Solana SPL Memo v2 Payload:** \`${sanitizeMdInline(anchor?.memoText || "")}\`

### Top 2026 Milestones
| Date | Category | Milestone | Impact |
| :--- | :--- | :--- | :---: |
${topLines}

### Key Themes & 2027 Carry-Forward Goals
${themes}

**2027 Focus:**
${goals}

## Demo
See attached screenshots of the ChronoCapsule 2026 Studio (desktop & mobile views + self-contained HTML capsule export).

## Code
${safeRepo}

## How I Built It
1. **Deterministic Canonical Merkle Capsule:** Normalized every 2026 milestone into sorted-key canonical JSON, built a SHA-256 Merkle tree (\`src/merkle_capsule.js\`), and generated per-milestone inclusion proofs so anyone can verify a single achievement without exposing private notes.
2. **Solana SPL Memo v2 Anchoring:** Implemented Base58 encoding and Legacy Message serialization from scratch (\`src/solana_anchor.js\`) to construct real \`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr\` transactions and verify finalized devnet/mainnet anchor signatures via Solana JSON-RPC \`getTransaction\`.
3. **Google AI (Gemini 2.5 Flash) Structured Synthesis:** Added \`src/gemini_synthesizer.js\` using \`gemini-2.5-flash\` with \`responseMimeType: "application/json"\` and a strict \`responseSchema\`, paired with a deterministic offline synthesizer so the archive remains 100% functional without external keys.

## Prize Categories
- **Best Use of Solana** (SPL Memo v2 Merkle root anchoring + JSON-RPC transaction verification)
- **Best Use of Google AI** (Gemini 2.5 Flash structured-JSON year-in-review synthesis)
`;
}

export function renderPrometheusMetrics(stats) {
  return [
    "# HELP chronocapsule_http_requests_total Total HTTP requests served.",
    "# TYPE chronocapsule_http_requests_total counter",
    `chronocapsule_http_requests_total ${stats.httpRequests}`,
    "# HELP chronocapsule_capsules_built_total Total Merkle capsules built.",
    "# TYPE chronocapsule_capsules_built_total counter",
    `chronocapsule_capsules_built_total ${stats.capsulesBuilt}`,
    "# HELP chronocapsule_milestones_indexed_total Total milestones hashed into capsules.",
    "# TYPE chronocapsule_milestones_indexed_total counter",
    `chronocapsule_milestones_indexed_total ${stats.milestonesIndexed}`,
    "# HELP chronocapsule_merkle_proofs_verified_total Total Merkle inclusion proofs verified.",
    "# TYPE chronocapsule_merkle_proofs_verified_total counter",
    `chronocapsule_merkle_proofs_verified_total ${stats.proofsVerified}`,
    "# HELP chronocapsule_solana_tx_built_total Total Solana Memo v2 transaction payloads built.",
    "# TYPE chronocapsule_solana_tx_built_total counter",
    `chronocapsule_solana_tx_built_total ${stats.solanaTxBuilt}`,
    "# HELP chronocapsule_gemini_syntheses_total Total AI/offline capsule syntheses.",
    "# TYPE chronocapsule_gemini_syntheses_total counter",
    `chronocapsule_gemini_syntheses_total ${stats.synthesesRun}`,
    "# HELP chronocapsule_bundles_verified_total Total full JSON capsule bundles verified.",
    "# TYPE chronocapsule_bundles_verified_total counter",
    `chronocapsule_bundles_verified_total ${stats.bundlesVerified}`,
    "",
  ].join("\n");
}
