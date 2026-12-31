---
title: "ChronoCapsule 2026: A Verifiable Local-First 2026 Engineering Archive with Solana Memo v2 & Gemini"
published: false
tags: devchallenge, newyearchallenge, solana, gemini
---

*This is a submission for the [DEV New Year Challenge: Build Your 2026 Archive](https://dev.to/challenges/new-year-2026-12-30)*

## What I Built
**ChronoCapsule 2026** is a local-first, zero-dependency Node.js 22+ ESM studio that turns a developer's 2026 milestones into an interactive year-in-review archive sealed with a deterministic **SHA-256 Merkle root**, an unsigned **Solana SPL Memo v2** (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) on-chain anchor payload, and a structured **Google Gemini 2.5 Flash** reflection & 2027 carry-forward summary.

Instead of handing personal activity logs to a third-party SaaS wrapper, ChronoCapsule runs locally on `127.0.0.1` and exports a self-contained static HTML time capsule (with inline SVG activity charts), a verifiable JSON Merkle proof bundle, and a ready-to-publish DEV.to post.

## Demo
![ChronoCapsule 2026 Desktop Studio](https://raw.githubusercontent.com/atrophes/dev-2026-year-archive/main/assets/desktop-studio.png)

![ChronoCapsule 2026 Mobile Studio](https://raw.githubusercontent.com/atrophes/dev-2026-year-archive/main/assets/mobile-studio.png)

- Interactive local run: `npm start` -> `http://127.0.0.1:8788`

## Code
- Public repository: `https://github.com/atrophes/dev-2026-year-archive`

## How I Built It
1. **Deterministic Canonical Merkle Capsule (`src/merkle_capsule.js`):** Every milestone is normalized (calendar-date validated, duplicate/blank-ID, credentialed-URL, and IPv4/IPv6/numeric-IP SSRF guarded, control/bidi characters stripped) and serialized via sorted-key canonical JSON before building a SHA-256 Merkle tree, Q1–Q4 velocity telemetry, per-milestone inclusion proofs (`POST /api/verify-proof`), standalone `chronocapsule-proof/v1` selective-disclosure cards (`POST /api/selective-proof` / `POST /api/verify-selective-proof`), and schema-validated full-bundle verification (`POST /api/verify-bundle`). Anyone can verify a single milestone or full exported capsule without seeing private notes.
2. **Solana SPL Memo v2 Anchoring (`src/solana_anchor.js`):** Implemented Base58 encoding/decoding, Solana Legacy Transaction Message serialization, and a strict multi-instruction binary transaction inspector (`POST /api/solana/inspect` supporting `ComputeBudget` + multi-memo `MemoSq4g...`, message header/unique-account bounds, canonical `compact-u16`, structured `parseChronoMemo` extraction, and unconditional trailing-byte validation) from scratch with zero third-party SDK dependencies. The studio generates an unsigned `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` transaction carrying `CHRONO2026|v1|2026|<merkleRoot>|count=<N>|owner=<handle>`, fetches `getLatestBlockhash` on Devnet/Mainnet, and verifies finalized top-level & CPI inner-instruction signatures via `getTransaction` JSON-RPC logs. No private keys ever touch the server.
3. **Google AI / Gemini 2.5 Flash Structured Synthesis (`src/gemini_synthesizer.js`):** Calls `gemini-2.5-flash:generateContent` with `responseMimeType: "application/json"` and a strict `responseSchema` (`headline`, `executiveSummary`, `dominantThemes`, `highlightMilestones`, `goals2027`), backed by a deterministic offline synthesizer so the app remains 100% functional without keys or network access.
4. **Hardened Local Studio & Zero-Network HTML Export (`src/server.js`, `src/exporter.js`, `public/`):** Enforces `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict `Content-Security-Policy`, `1 MiB` payload limits (`413`), and safe DOM rendering (`textContent` / SVG `createElementNS`).

## Prize Categories
- **Best Use of Solana** — Real SPL Memo v2 transaction message serializer + Solana JSON-RPC `getLatestBlockhash` & `getTransaction` Merkle root verifier.
- **Best Use of Google AI** — Gemini 2.5 Flash structured JSON schema reflection & 2027 goal synthesis with grounded metric input and deterministic fallback.

---
*Author: Dustin*
