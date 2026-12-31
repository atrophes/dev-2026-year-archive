const CATEGORIES = ["all", "shipping", "oss", "security", "writing", "learning"];

const state = {
  bundle: null,
  activeCategory: "all",
  selectedMilestoneId: null,
  lastExportFilename: "chronocapsule-2026-post.md",
};

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

function renderHeatmap(monthlyCounts) {
  const container = document.getElementById("heatmapContainer");
  container.replaceChildren();
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 620 132");
  svg.setAttribute("width", "100%");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "2026 Monthly Activity Chart");

  const maxImpact = Math.max(1, ...monthlyCounts.map((m) => m.impactSum));
  monthlyCounts.forEach((m, idx) => {
    const x = 16 + idx * 50;
    const barH = m.impactSum === 0 ? 6 : Math.max(14, Math.round((m.impactSum / maxImpact) * 76));
    const y = 92 - barH;
    const opacity = m.count === 0 ? "0.22" : (0.45 + 0.55 * (m.impactSum / maxImpact)).toFixed(2);

    const rect = document.createElementNS(svgNs, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", "40");
    rect.setAttribute("height", String(barH));
    rect.setAttribute("rx", "6");
    rect.setAttribute("fill", "#38bdf8");
    rect.setAttribute("fill-opacity", opacity);

    const countText = document.createElementNS(svgNs, "text");
    countText.setAttribute("x", String(x + 20));
    countText.setAttribute("y", String(y - 6));
    countText.setAttribute("text-anchor", "middle");
    countText.setAttribute("font-size", "11");
    countText.setAttribute("fill", "#e2e8f0");
    countText.textContent = String(m.count);

    const labelText = document.createElementNS(svgNs, "text");
    labelText.setAttribute("x", String(x + 20));
    labelText.setAttribute("y", "114");
    labelText.setAttribute("text-anchor", "middle");
    labelText.setAttribute("font-size", "11");
    labelText.setAttribute("fill", "#94a3b8");
    labelText.textContent = m.label;

    svg.appendChild(rect);
    svg.appendChild(countText);
    svg.appendChild(labelText);
  });

  container.appendChild(svg);
}

function renderFilterPills() {
  const row = document.getElementById("categoryFilters");
  row.replaceChildren();
  for (const cat of CATEGORIES) {
    const btn = el("button", `filter-pill${state.activeCategory === cat ? " active" : ""}`, cat.toUpperCase());
    btn.type = "button";
    btn.addEventListener("click", () => {
      state.activeCategory = cat;
      renderFilterPills();
      renderTimeline();
    });
    row.appendChild(btn);
  }
}

async function inspectProof(milestone) {
  state.selectedMilestoneId = milestone.id;
  renderTimeline();
  const proof = state.bundle.capsule.proofs.find((p) => p.milestoneId === milestone.id);
  try {
    const verified = await fetchJson("/api/verify-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        milestone,
        siblings: proof?.siblings || [],
        merkleRoot: state.bundle.capsule.merkleRoot,
      }),
    });
    document.getElementById("proofStatus").textContent = verified.valid
      ? `VERIFIED inclusion proof for "${milestone.title}"`
      : "Proof verification failed";
    document.getElementById("proofDetails").textContent = JSON.stringify(
      {
        leafHash: verified.leafHash,
        siblingCount: proof?.siblings?.length || 0,
        computedRoot: verified.computedRoot,
        valid: verified.valid,
      },
      null,
      2
    );
  } catch (err) {
    document.getElementById("proofStatus").textContent = `Proof check error: ${err.message}`;
  }
}

async function removeMilestone(milestoneId) {
  const current = state.bundle?.capsule?.milestones || [];
  if (current.length <= 1) {
    document.getElementById("bundleVerifyStatus").textContent = "Cannot remove the last remaining milestone.";
    return;
  }
  const remaining = current.filter((m) => m.id !== milestoneId);
  if (state.selectedMilestoneId === milestoneId) {
    state.selectedMilestoneId = remaining[0]?.id || null;
  }
  try {
    const data = await fetchJson("/api/capsule", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: document.getElementById("ownerInput").value,
        milestones: remaining,
        geminiApiKey: document.getElementById("geminiKeyInput").value,
      }),
    });
    renderBundle(data);
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Remove failed: ${err.message}`;
  }
}

function renderTimeline() {
  const list = document.getElementById("timelineList");
  list.replaceChildren();
  const items = state.bundle.capsule.milestones.filter(
    (m) => state.activeCategory === "all" || m.category === state.activeCategory
  );
  for (const m of items) {
    const row = el("div", "milestone-row");
    const btn = el("button", `milestone-item${state.selectedMilestoneId === m.id ? " selected" : ""}`);
    btn.type = "button";
    const meta = el("div", "milestone-meta");
    meta.appendChild(el("span", "", `${m.date} · ${m.category.toUpperCase()}`));
    meta.appendChild(el("span", "", `Impact ${m.impact}/10`));
    btn.appendChild(meta);
    btn.appendChild(el("div", "milestone-title", m.title));
    if (m.summary) {
      btn.appendChild(el("div", "milestone-desc", m.summary));
    }
    if ((m.tags && m.tags.length > 0) || m.repoUrl) {
      const foot = el("div", "milestone-foot");
      for (const tag of m.tags || []) {
        foot.appendChild(el("span", "tag-chip", `#${tag}`));
      }
      if (m.repoUrl) {
        foot.appendChild(el("span", "repo-chip", "repo linked"));
      }
      btn.appendChild(foot);
    }
    btn.addEventListener("click", () => inspectProof(m));

    const delBtn = el("button", "btn-del", "×");
    delBtn.type = "button";
    delBtn.setAttribute("aria-label", `Remove ${m.title}`);
    delBtn.title = "Remove milestone and reseal";
    delBtn.addEventListener("click", () => removeMilestone(m.id));

    row.appendChild(btn);
    row.appendChild(delBtn);
    list.appendChild(row);
  }
}

function renderQuarterlyStrip(quarterlyCounts = []) {
  const strip = document.getElementById("quarterlyStrip");
  if (!strip) return;
  strip.replaceChildren();
  for (const q of quarterlyCounts) {
    const chip = el("div", "quarter-pill");
    chip.appendChild(el("strong", "", q.quarter));
    chip.appendChild(el("span", "", ` ${q.count} items · ${q.impactSum} pts (${q.sharePct}%)`));
    strip.appendChild(chip);
  }
}

function renderBundle(bundle) {
  state.bundle = bundle;
  const { capsule, anchor, synthesis } = bundle;
  document.getElementById("ownerInput").value = capsule.owner;
  document.getElementById("kpiCount").textContent = String(capsule.metrics.totalMilestones);
  document.getElementById("kpiMonths").textContent = `${capsule.metrics.activeMonths}/12`;
  document.getElementById("kpiStreak").textContent = `${capsule.metrics.longestStreakMonths}m`;
  document.getElementById("kpiImpact").textContent = `${capsule.metrics.averageImpact}/10`;
  document.getElementById("merkleRootText").textContent = capsule.merkleRoot;
  document.getElementById("statusBadge").textContent = `Sealed · ${capsule.milestoneCount} milestones`;
  document.getElementById("bundleVerifyStatus").textContent = "";

  renderHeatmap(capsule.metrics.monthlyCounts);
  renderQuarterlyStrip(capsule.metrics.quarterlyCounts);

  document.getElementById("synthProviderBadge").textContent = `${synthesis.provider} (${synthesis.model})`;
  document.getElementById("synthHeadline").textContent = synthesis.headline;
  document.getElementById("synthSummary").textContent = synthesis.executiveSummary;

  const themesEl = document.getElementById("synthThemes");
  themesEl.replaceChildren();
  for (const t of synthesis.dominantThemes || []) themesEl.appendChild(el("li", "", t));

  const goalsEl = document.getElementById("synthGoals");
  goalsEl.replaceChildren();
  for (const g of synthesis.goals2027 || []) goalsEl.appendChild(el("li", "", g));

  document.getElementById("solanaMemoText").textContent = anchor.memoText;
  document.getElementById("solanaTxPreview").textContent = anchor.unsignedTxBase64;

  renderFilterPills();
  renderTimeline();
  if (capsule.milestones[0] && !state.selectedMilestoneId) {
    inspectProof(capsule.milestones[0]);
  }
}

async function rebuildCapsule() {
  const res = await fetch("/api/capsule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      owner: document.getElementById("ownerInput").value,
      milestones: state.bundle?.capsule?.milestones,
      geminiApiKey: document.getElementById("geminiKeyInput").value,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to build capsule");
  renderBundle(data);
}

function downloadText(filename, mime, content) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

document.getElementById("btnResetSample").addEventListener("click", async () => {
  state.selectedMilestoneId = null;
  try {
    renderBundle(await fetchJson("/api/sample"));
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Reset failed: ${err.message}`;
  }
});

document.getElementById("btnRunGemini").addEventListener("click", async () => {
  try {
    await rebuildCapsule();
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Synthesis error: ${err.message}`;
  }
});

document.getElementById("btnVerifyBundle").addEventListener("click", async () => {
  if (!state.bundle?.capsule) return;
  try {
    const data = await fetchJson("/api/verify-bundle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ capsule: state.bundle.capsule }),
    });
    document.getElementById("bundleVerifyStatus").textContent = data.valid
      ? `BUNDLE VERIFIED: ${data.verifiedCount}/${data.milestoneCount} inclusion proofs match root ${data.computedRoot.slice(0, 16)}...`
      : `BUNDLE FAILED: ${data.error || `failed IDs: ${(data.failedIds || []).join(", ")}`}`;
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Bundle verification error: ${err.message}`;
  }
});

document.getElementById("btnExportSelectiveProof").addEventListener("click", async () => {
  const capsule = state.bundle?.capsule;
  if (!capsule) return;
  const targetId = state.selectedMilestoneId || capsule.milestones[0]?.id;
  try {
    const card = await fetchJson("/api/selective-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: capsule.owner,
        milestones: capsule.milestones,
        milestoneId: targetId,
      }),
    });
    downloadText(`selective-proof-${card.milestone.id}.json`, "application/json", JSON.stringify(card, null, 2));
    document.getElementById("proofStatus").textContent = `Exported selective-disclosure card for "${card.milestone.title}"`;
  } catch (err) {
    document.getElementById("proofStatus").textContent = `Selective export error: ${err.message}`;
  }
});

document.getElementById("btnLoadCurrentToVerifier").addEventListener("click", () => {
  if (!state.bundle?.capsule) return;
  document.getElementById("bundleJsonInput").value = JSON.stringify(state.bundle.capsule, null, 2);
  document.getElementById("externalBundleStatus").textContent = "Loaded current sealed capsule into verifier box.";
});

document.getElementById("btnVerifyExternalBundle").addEventListener("click", async () => {
  const raw = document.getElementById("bundleJsonInput").value.trim();
  const out = document.getElementById("externalBundleStatus");
  if (!raw) {
    out.textContent = "Paste an exported capsule JSON or selective proof card first.";
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    out.textContent = "Invalid JSON syntax.";
    return;
  }
  try {
    if (parsed && parsed.schema === "chronocapsule-proof/v1") {
      const data = await fetchJson("/api/verify-selective-proof", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ card: parsed }),
      });
      out.textContent = data.valid
        ? `SELECTIVE PROOF VERIFIED: "${data.milestoneId}" matches root ${data.computedRoot.slice(0, 16)}...`
        : `SELECTIVE PROOF FAILED: ${data.error || "invalid inclusion proof"}`;
      return;
    }
    const data = await fetchJson("/api/verify-bundle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed),
    });
    out.textContent = data.valid
      ? `EXTERNAL BUNDLE VERIFIED: ${data.verifiedCount}/${data.milestoneCount} proofs valid (root ${data.computedRoot.slice(0, 16)}...)`
      : `EXTERNAL BUNDLE FAILED: ${data.error || `failed IDs: ${(data.failedIds || []).join(", ")}`}`;
  } catch (err) {
    out.textContent = `Verification error: ${err.message}`;
  }
});

document.getElementById("btnImportGithub").addEventListener("click", async () => {
  const username = document.getElementById("ownerInput").value.trim();
  const statusEl = document.getElementById("solanaVerifyResult");
  try {
    const data = await fetchJson("/api/github/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    if (data.capsule) {
      state.selectedMilestoneId = null;
      renderBundle(data);
    } else {
      statusEl.textContent = data.warning || "No public events found";
    }
  } catch (err) {
    statusEl.textContent = `GitHub import error: ${err.message}`;
  }
});

document.getElementById("btnPrepareSolana").addEventListener("click", async () => {
  const network = document.getElementById("solanaNetwork").value;
  const statusEl = document.getElementById("solanaVerifyResult");
  try {
    const data = await fetchJson("/api/solana/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: state.bundle.capsule.owner,
        milestones: state.bundle.capsule.milestones,
        network,
      }),
    });
    document.getElementById("solanaMemoText").textContent = data.transaction.memoText;
    document.getElementById("solanaTxPreview").textContent = data.transaction.unsignedTxBase64;
    statusEl.textContent = data.liveBlockhash
      ? `Prepared against live ${network} slot ${data.slot}`
      : data.rpcWarning || "Prepared unsigned Memo v2 transaction";
  } catch (err) {
    statusEl.textContent = `Prepare failed: ${err.message}`;
  }
});

document.getElementById("btnInspectSolana").addEventListener("click", async () => {
  const unsignedTxBase64 = document.getElementById("solanaTxPreview").textContent.trim();
  const statusEl = document.getElementById("solanaVerifyResult");
  try {
    const data = await fetchJson("/api/solana/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unsignedTxBase64 }),
    });
    const parsed = data.parsedMemo
      ? ` · Root ${data.parsedMemo.merkleRoot.slice(0, 12)}... (${data.parsedMemo.milestoneCount} milestones, owner=${data.parsedMemo.owner})`
      : "";
    statusEl.textContent = `Decoded ${data.totalTxBytes}B Legacy Tx (${data.instructionCount} ix, memo#${data.memoInstructionIndex}) · Program ${data.programId} · FeePayer ${data.feePayer.slice(0, 10)}...${parsed}`;
  } catch (err) {
    statusEl.textContent = err.message || "Failed to inspect tx";
  }
});

document.getElementById("btnVerifySolana").addEventListener("click", async () => {
  const signature = document.getElementById("solanaSigInput").value.trim();
  const network = document.getElementById("solanaNetwork").value;
  const statusEl = document.getElementById("solanaVerifyResult");
  try {
    const data = await fetchJson("/api/solana/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        signature,
        merkleRoot: state.bundle.capsule.merkleRoot,
        network,
      }),
    });
    statusEl.textContent = `${data.verified ? "VERIFIED" : "UNVERIFIED"} (${data.reason})`;
  } catch (err) {
    statusEl.textContent = `Verify error: ${err.message}`;
  }
});

document.getElementById("addMilestoneForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const tagsRaw = document.getElementById("mTags").value;
  const repoRaw = document.getElementById("mRepoUrl")?.value?.trim() || "";
  const newItem = {
    id: `m-${Date.now()}`,
    date: document.getElementById("mDate").value,
    category: document.getElementById("mCategory").value,
    title: document.getElementById("mTitle").value,
    impact: Number(document.getElementById("mImpact").value),
    tags: tagsRaw.split(",").map((x) => x.trim()).filter(Boolean),
    repoUrl: repoRaw,
    summary: document.getElementById("mSummary").value,
  };
  const updated = [...state.bundle.capsule.milestones, newItem];
  state.selectedMilestoneId = newItem.id;
  try {
    const data = await fetchJson("/api/capsule", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: document.getElementById("ownerInput").value,
        milestones: updated,
        geminiApiKey: document.getElementById("geminiKeyInput").value,
      }),
    });
    renderBundle(data);
    document.getElementById("mTitle").value = "";
    document.getElementById("mSummary").value = "";
    if (document.getElementById("mRepoUrl")) document.getElementById("mRepoUrl").value = "";
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Add failed: ${err.message}`;
  }
});

document.getElementById("btnExportHtml").addEventListener("click", async () => {
  try {
    const res = await fetch("/api/export/html", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: state.bundle.capsule.owner,
        milestones: state.bundle.capsule.milestones,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    downloadText("chronocapsule-2026.html", "text/html", html);
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `HTML export failed: ${err.message}`;
  }
});

document.getElementById("btnExportJson").addEventListener("click", () => {
  downloadText("chronocapsule-2026.json", "application/json", JSON.stringify(state.bundle, null, 2));
});

async function exportMarkdownPost(mode, headingText, filename) {
  try {
    const res = await fetch("/api/export/markdown", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: state.bundle.capsule.owner,
        milestones: state.bundle.capsule.milestones,
        mode,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const md = await res.text();
    state.lastExportFilename = filename;
    document.getElementById("exportPreviewTitle").textContent = headingText;
    document.getElementById("exportPreviewBody").textContent = md;
    document.getElementById("exportPreviewCard").classList.remove("hidden");
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Markdown export failed: ${err.message}`;
  }
}

document.getElementById("btnExportMd").addEventListener("click", () => {
  exportMarkdownPost("archive", "DEV.to #newyearchallenge — 2026 Archive Draft", "dev-2026-archive.md");
});

document.getElementById("btnExportGoalsMd").addEventListener("click", () => {
  exportMarkdownPost("goals2027", "DEV.to #newyearchallenge — Goals for 2027 Draft", "dev-2027-goals.md");
});

document.getElementById("btnDownloadPreview").addEventListener("click", () => {
  const text = document.getElementById("exportPreviewBody").textContent;
  downloadText(state.lastExportFilename || "chronocapsule-export.md", "text/markdown", text);
});

document.getElementById("btnCopyPreview").addEventListener("click", async () => {
  const text = document.getElementById("exportPreviewBody").textContent;
  try {
    await navigator.clipboard.writeText(text);
    document.getElementById("btnCopyPreview").textContent = "Copied!";
  } catch {
    document.getElementById("btnCopyPreview").textContent = "Copy manually";
  }
});

(async () => {
  try {
    renderBundle(await fetchJson("/api/sample"));
  } catch (err) {
    document.getElementById("bundleVerifyStatus").textContent = `Bootstrap failed: ${err.message}`;
  }
})();
