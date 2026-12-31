import { sanitizeText } from "./merkle_capsule.js";

export const GEMINI_MODEL = "gemini-2.5-flash";

export const GEMINI_RESPONSE_SCHEMA = Object.freeze({
  type: "OBJECT",
  properties: {
    headline: { type: "STRING" },
    executiveSummary: { type: "STRING" },
    dominantThemes: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
    highlightMilestones: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
    goals2027: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
  },
  required: ["headline", "executiveSummary", "dominantThemes", "highlightMilestones", "goals2027"],
});

export function synthesizeOffline(capsule) {
  const { metrics, milestones, merkleRoot, owner } = capsule;
  const sortedCats = Object.entries(metrics.categoryCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const topCat = sortedCats[0]?.[0] || "shipping";
  const topTagList = metrics.topTags.slice(0, 3).map((t) => `#${t.tag}`);
  const peak = metrics.peakMonth;
  const highlights = metrics.topMilestones.slice(0, 3).map(
    (m) => `${m.date} [${m.category.toUpperCase()}] ${m.title} (impact ${m.impact}/10)`
  );

  const dominantThemes = [
    `Primary focus: ${topCat} (${sortedCats[0]?.[1] || milestones.length}/${metrics.totalMilestones} milestones)`,
    `Consistency: ${metrics.activeMonths}/12 active months (longest streak ${metrics.longestStreakMonths}m)`,
    topTagList.length > 0 ? `Core stack & topics: ${topTagList.join(", ")}` : "Cross-disciplinary engineering execution",
  ];

  const goals2027 = [
    `Sustain ${Math.max(metrics.longestStreakMonths + 1, 6)}+ consecutive months of verifiable open-source shipping`,
    `Turn peak ${peak.label} 2026 momentum (${peak.count} milestones) into production adoption and community write-ups`,
    "Cryptographically anchor quarterly engineering capsules so milestones stay portable and independently verifiable",
  ];

  return {
    provider: "deterministic-offline",
    model: "local-heuristic-v1",
    headline: `${owner}'s 2026 Archive: ${metrics.totalMilestones} Verified Milestones Across ${metrics.activeMonths} Months`,
    executiveSummary:
      `In 2026, ${owner} logged ${metrics.totalMilestones} milestones with an average impact of ${metrics.averageImpact}/10, ` +
      `peaking in ${peak.label} (${peak.count} milestones, ${peak.impactSum} impact pts). ` +
      `The capsule is sealed under SHA-256 Merkle root ${merkleRoot.slice(0, 12)}... for tamper-evident verification.`,
    dominantThemes,
    highlightMilestones: highlights,
    goals2027,
  };
}

export async function synthesizeWithGemini(
  capsule,
  { apiKey = "", fetchImpl = globalThis.fetch, model = GEMINI_MODEL } = {}
) {
  const trimmedKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!trimmedKey) {
    return synthesizeOffline(capsule);
  }

  const compactSummary = {
    owner: capsule.owner,
    year: capsule.year,
    merkleRootPrefix: capsule.merkleRoot.slice(0, 16),
    metrics: {
      totalMilestones: capsule.metrics.totalMilestones,
      averageImpact: capsule.metrics.averageImpact,
      activeMonths: capsule.metrics.activeMonths,
      longestStreakMonths: capsule.metrics.longestStreakMonths,
      peakMonth: capsule.metrics.peakMonth,
      categoryCounts: capsule.metrics.categoryCounts,
      topTags: capsule.metrics.topTags,
    },
    milestones: capsule.milestones.slice(0, 40).map((m) => ({
      date: m.date,
      category: m.category,
      impact: m.impact,
      title: m.title,
      tags: m.tags,
    })),
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": trimmedKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                "You are generating a concise, grounded 2026 Developer Year-in-Review and 2027 Goals summary. " +
                "Only cite facts present in the JSON below.\n\n" +
                JSON.stringify(compactSummary),
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: "application/json",
        responseSchema: GEMINI_RESPONSE_SCHEMA,
      },
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }
  const payload = await res.json();
  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Gemini API returned empty structured content");
  }
  const parsed = JSON.parse(rawText);
  return {
    provider: "google-gemini-api",
    model,
    headline: sanitizeText(parsed.headline || "", 160),
    executiveSummary: sanitizeText(parsed.executiveSummary || "", 700),
    dominantThemes: Array.isArray(parsed.dominantThemes)
      ? parsed.dominantThemes.map((x) => sanitizeText(String(x), 180)).filter(Boolean).slice(0, 5)
      : [],
    highlightMilestones: Array.isArray(parsed.highlightMilestones)
      ? parsed.highlightMilestones.map((x) => sanitizeText(String(x), 200)).filter(Boolean).slice(0, 5)
      : [],
    goals2027: Array.isArray(parsed.goals2027)
      ? parsed.goals2027.map((x) => sanitizeText(String(x), 200)).filter(Boolean).slice(0, 5)
      : [],
  };
}
