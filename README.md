# ChronoCapsule 2026 — Verifiable Local-First 2026 Engineering Archive

**ChronoCapsule 2026** is a zero-dependency Node.js 22+ ESM studio and cryptographic archive builder created for the [DEV New Year Challenge (`$1,000` prize pool, ends Jan 17, 2027)](https://dev.to/challenges/new-year-2026-12-30).

It turns a developer's 2026 milestones into an interactive timeline, seals them under a deterministic **SHA-256 Merkle Tree**, builds an unsigned **Solana SPL Memo v2** (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) anchor transaction with live JSON-RPC verification, and synthesizes 2026 themes and 2027 carry-forward goals via **Google AI (Gemini 2.5 Flash)** structured JSON output (with a full deterministic offline fallback).

## Key Features
- **Deterministic Canonical Merkle Capsule (`src/merkle_capsule.js`):** Sorted-key JSON canonicalization + SHA-256 Merkle tree + duplicate-ID/whitespace-ID/credential-URL & IPv4/IPv6/numeric-IP SSRF rejection + per-milestone inclusion proof verification (`verifyMerkleProof`), selective-disclosure proof cards (`chronocapsule-proof/v1` via `exportSelectiveProof`/`verifySelectiveProofCard`), schema-checked full-bundle verifier (`verifyProofBundle`), and Q1–Q4 quarterly impact telemetry so any single 2026 achievement or exported capsule can be proven independently without exposing private notes.
- **Solana SPL Memo v2 Anchoring (`src/solana_anchor.js`):** Clean-room Base58 codec, Legacy Transaction Message serializer, strict multi-instruction binary transaction byte inspector (`inspectSolanaMemoTransaction` supporting `ComputeBudget` + `MemoSq4g...`, message header/unique-account bounds, multi-memo `CHRONO2026` selection, canonical `compact-u16`, & `parseChronoMemo`) embedding `CHRONO2026|v1|2026|<merkleRoot>|count=<N>|owner=<handle>` into an unsigned transaction (zero private keys handled locally), plus `getLatestBlockhash` and strict CPI-aware `getTransaction` JSON-RPC verification.
- **Google AI / Gemini 2.5 Flash Synthesis (`src/gemini_synthesizer.js`):** Calls `gemini-2.5-flash` with `responseMimeType: "application/json"` and an explicit `responseSchema` (`headline`, `executiveSummary`, `dominantThemes`, `highlightMilestones`, `goals2027`) when an API key is provided at runtime, falling back cleanly to `synthesizeOffline` when offline.
- **Public GitHub Events Importer (`src/github_ingest.js`):** Optional public `api.github.com/users/<handle>/events/public` ingestion alongside a built-in 14-milestone 2026 sample dataset.
- **1-Click Zero-Network Exports & Interactive Curation (`src/exporter.js`, `public/`):** Exports a self-contained static HTML Time Capsule (inline SVG chart, Q1–Q4 breakdown, safe repo links, proof digests), JSON Proof Bundle, interactive pasted-JSON proof bundle verifier, milestone add/remove resealing, and downloadable pre-filled DEV.to `#newyearchallenge` drafts for both **2026 Archive** ([DEV_SUBMISSION.md](./DEV_SUBMISSION.md)) and **Goals for 2027** ([DEV_2027_GOALS_SUBMISSION.md](./DEV_2027_GOALS_SUBMISSION.md)).

## Quick Start

```bash
npm test
npm run demo
npm run bench
npm start
# Open http://127.0.0.1:8788
```

## HTTP API Endpoints
- `GET /healthz` — Service status
- `GET /metrics` — Prometheus counters (`chronocapsule_capsules_built_total`, `chronocapsule_merkle_proofs_verified_total`, etc.)
- `GET /api/sample` — Build capsule, Merkle proofs, Solana Memo payload, and synthesis for the sample 2026 archive
- `POST /api/capsule` — Build & reseal a custom archive (`{ owner, milestones, geminiApiKey? }`)
- `POST /api/verify-proof` — Verify a single milestone's SHA-256 Merkle inclusion proof
- `POST /api/verify-bundle` — Verify an entire exported capsule JSON bundle (`merkleRoot` + all inclusion proofs)
- `POST /api/selective-proof` — Export a compact `chronocapsule-proof/v1` selective-disclosure card for one milestone
- `POST /api/verify-selective-proof` — Independently verify a selective-disclosure proof card against its Merkle root
- `POST /api/solana/prepare` — Prepare an unsigned Solana Memo v2 transaction (with optional live Devnet/Mainnet blockhash)
- `POST /api/solana/inspect` — Decode and verify a Base64 Legacy Solana Memo v2 transaction's bytes
- `POST /api/solana/verify` — Verify an on-chain Solana Memo signature via JSON-RPC `getTransaction`
- `POST /api/github/import` — Import public GitHub events for a handle
- `POST /api/export/html` — Render standalone offline HTML Time Capsule
- `POST /api/export/markdown` — Render DEV.to `#newyearchallenge` submission draft (`mode: "archive" | "goals2027"`)

## License
MIT — see [LICENSE](./LICENSE).
