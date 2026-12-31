import { sanitizeText } from "./merkle_capsule.js";

const GITHUB_USER_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

export const SAMPLE_2026_MILESTONES = Object.freeze([
  {
    id: "m-2026-01-12",
    date: "2026-01-12",
    title: "Built deterministic Go HTTP budget gateway for multi-tenant LLM traffic",
    category: "shipping",
    summary: "Implemented rolling USD token quotas, SSE streaming usage reconciliation, and circuit-breaker failover with zero external runtime dependencies.",
    impact: 9,
    tags: ["go", "kubernetes", "llm", "finops"],
  },
  {
    id: "m-2026-02-04",
    date: "2026-02-04",
    title: "Published technical deep dive on zero-copy Web Worker buffer handoffs",
    category: "writing",
    summary: "Benchmarked ArrayBuffer transferables vs SharedArrayBuffer copies under strict Content-Security-Policy Worker constraints.",
    impact: 7,
    tags: ["javascript", "web-workers", "csp"],
  },
  {
    id: "m-2026-03-19",
    date: "2026-03-19",
    title: "Shipped GraphQL & MCP tool-call policy proxy with fragment cycle detection",
    category: "security",
    summary: "Added recursive selection-set depth enforcement, SSRF URL blocking, and sliding-window per-tenant rate limits.",
    impact: 8,
    tags: ["security", "graphql", "mcp", "nodejs"],
  },
  {
    id: "m-2026-04-08",
    date: "2026-04-08",
    title: "Designed episodic + semantic agent memory store with BM25 retrieval",
    category: "shipping",
    summary: "Built deterministic ADD/UPDATE/NOOP/DELETE consolidation and prompt-budget packing achieving 88% token reduction.",
    impact: 8,
    tags: ["ai-agents", "memory", "bm25"],
  },
  {
    id: "m-2026-05-22",
    date: "2026-05-22",
    title: "Completed formal invariant modeling for cross-chain bridge escrow math",
    category: "learning",
    summary: "Studied fixed-point rounding monotonicity, replay nonces, and state-cache consistency across EVM and UTXO DAG runtimes.",
    impact: 7,
    tags: ["cryptography", "defi", "verification"],
  },
  {
    id: "m-2026-06-15",
    date: "2026-06-15",
    title: "Released POSIX atomic symlink deploy script with SRI pre-flight gate",
    category: "oss",
    summary: "Eliminated asset-skew races during rolling front-end releases using mkdir locks and Subresource Integrity verification.",
    impact: 8,
    tags: ["devops", "sri", "nginx"],
  },
  {
    id: "m-2026-07-11",
    date: "2026-07-11",
    title: "Built Playwright CI flakiness analyzer using 95% Wilson score bounds",
    category: "oss",
    summary: "Added static AST-free comment-aware anti-pattern scanning and expiring quarantine gates for CI pipelines.",
    impact: 7,
    tags: ["playwright", "ci", "testing"],
  },
  {
    id: "m-2026-08-27",
    date: "2026-08-27",
    title: "Implemented Python asyncio dual RPM/TPM rate limiter & SSE failover client",
    category: "shipping",
    summary: "Cut p95 tail latency by 77% using hedged calls and bulkhead semaphores across streaming LLM completions.",
    impact: 8,
    tags: ["python", "asyncio", "streaming"],
  },
  {
    id: "m-2026-09-14",
    date: "2026-09-14",
    title: "Built 90-day perpetual funding & order-book microstructure simulator",
    category: "learning",
    summary: "Modeled spot-hedgeability constraints and fee-adjusted carry dispersion across public exchange APIs with zero capital risked.",
    impact: 6,
    tags: ["quant", "python", "backtest"],
  },
  {
    id: "m-2026-10-18",
    date: "2026-10-18",
    title: "Shipped deterministic AI invoice & treasury policy firewall (MCP + HTTP)",
    category: "security",
    summary: "Blocked Unicode homoglyph spoofing, base64 prompt smuggling, and vendor-split smurfing behind a SHA-256 audit chain.",
    impact: 9,
    tags: ["fintech", "security", "mcp"],
  },
  {
    id: "m-2026-11-09",
    date: "2026-11-09",
    title: "Created LoL Bo5 Fearless Draft recommender with role-coverage solver",
    category: "shipping",
    summary: "Built 72-champion graph integrity checks, next-map lockout forecasting, and SQLite live esports feed ingestion.",
    impact: 8,
    tags: ["esports", "algorithms", "sqlite"],
  },
  {
    id: "m-2026-12-03",
    date: "2026-12-03",
    title: "Engineered Nemotron quality-gate cascade router cutting inference spend 30.9%",
    category: "shipping",
    summary: "Verified AST syntax, SSRF diff paths, and multi-tool OpenAI schemas before accepting fast-tier completions.",
    impact: 9,
    tags: ["llm", "evaluation", "agents"],
  },
  {
    id: "m-2026-12-21",
    date: "2026-12-21",
    title: "Built RFC 6455 ConversationRelay voice triage server with barge-in cancel",
    category: "shipping",
    summary: "Added HMAC-SHA1 webhook verification, multilingual DTMF escalation, and AbortController LLM stream preemption.",
    impact: 9,
    tags: ["voice-ai", "websocket", "sre"],
  },
  {
    id: "m-2026-12-31",
    date: "2026-12-31",
    title: "Sealed 2026 engineering archive with Solana Memo v2 & Gemini synthesis",
    category: "writing",
    summary: "Packaged a local-first Merkle time capsule ready for DEV New Year Challenge verification.",
    impact: 8,
    tags: ["solana", "gemini", "archive"],
  },
]);

export function parseGitHubEventsToMilestones(events, username) {
  if (!Array.isArray(events)) {
    throw new Error("GitHub events payload must be an array");
  }
  const cleanUser = sanitizeText(username || "github-user", 39);
  const grouped = new Map();

  for (const ev of events) {
    if (!ev || typeof ev !== "object") continue;
    const createdAt = typeof ev.created_at === "string" ? ev.created_at.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(createdAt)) continue;
    const repoName = sanitizeText(ev.repo?.name || "public/repo", 90);
    const evType = sanitizeText(ev.type || "Event", 40);
    const key = `${createdAt}|${repoName}|${evType}`;
    const existing = grouped.get(key) || {
      date: createdAt,
      repoName,
      evType,
      count: 0,
      commits: 0,
    };
    existing.count += 1;
    if (evType === "PushEvent" && Array.isArray(ev.payload?.commits)) {
      existing.commits += ev.payload.commits.length;
    }
    grouped.set(key, existing);
  }

  const milestones = [];
  let idx = 0;
  for (const entry of grouped.values()) {
    idx += 1;
    let category = "oss";
    let title = `${entry.evType} on ${entry.repoName}`;
    let impact = 6;
    if (entry.evType === "PushEvent") {
      category = "shipping";
      const commitLabel = entry.commits > 0 ? `${entry.commits} commit(s)` : `${entry.count} push(es)`;
      title = `Shipped ${commitLabel} to ${entry.repoName}`;
      impact = Math.min(9, 5 + entry.commits);
    } else if (entry.evType === "ReleaseEvent" || entry.evType === "CreateEvent") {
      category = "shipping";
      title = `Published release or branch on ${entry.repoName}`;
      impact = 8;
    } else if (entry.evType === "PullRequestEvent") {
      category = "oss";
      title = `Opened/merged pull request on ${entry.repoName}`;
      impact = 7;
    }

    milestones.push({
      id: `gh-${entry.date}-${idx}`,
      date: entry.date,
      title,
      category,
      summary: `Public GitHub ${entry.evType} activity imported for @${cleanUser}.`,
      impact,
      tags: ["github", category],
      repoUrl: `https://github.com/${entry.repoName}`,
    });
  }

  return milestones;
}

export async function fetchPublicGitHubMilestones(username, { fetchImpl = globalThis.fetch } = {}) {
  const clean = typeof username === "string" ? username.trim() : "";
  if (!GITHUB_USER_RE.test(clean)) {
    throw new Error("Invalid GitHub username format");
  }
  const url = `https://api.github.com/users/${encodeURIComponent(clean)}/events/public?per_page=50`;
  const res = await fetchImpl(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "chronocapsule-2026/0.1",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const events = await res.json();
  return parseGitHubEventsToMilestones(events, clean);
}
