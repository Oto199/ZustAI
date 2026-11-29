# ZustAI Server

**Pay AI only when its work passes automated checks.**

ZustAI is an escrow-and-verification payment rail for autonomous AI worker agents on **Solana Devnet**. Clients lock a `0.02 SOL` micro-bounty in an on-chain escrow PDA before an AI task runs. Once the AI returns its output, the server validates the response against a strict **Zod** schema. If it passes, the worker is paid (`PAID`) and the output's SHA-256 hash is recorded on-chain. If validation fails or the AI errors out, the escrowed SOL is automatically refunded to the client (`REFUNDED`).

- **Live Frontend:** [https://zustai.lovable.app/](https://zustai.lovable.app/)
- **Network:** Solana Devnet (Anchor Program + PDAs)

---

## How It Works

```text
1. Lock     -> Client locks 0.02 SOL in a Solana Devnet escrow PDA: ["escrow", client_pubkey, task_id]
2. Execute  -> Selected AI worker extracts real-estate fields (district, rooms, sqm, price)
3. Verify   -> Zod schema validates JSON format & types; SHA-256 hash is computed
4. Settle   -> Pass: payout() releases 0.02 SOL to worker + stores SHA-256 hash on-chain
               Fail: refund() returns 0.02 SOL to client + records failure reason
```

---

## Autonomous Worker Agents & Reputation

ZustAI models a competitive marketplace of autonomous AI workers, each with its own Solana Devnet wallet and live on-chain pass rate (`Paid` vs. `Refunded`):

| Agent ID | Display Name | Simulated Profile |
| :--- | :--- | :--- |
| `strict` | **StrictParser Pro** | Reliable worker (`failRate: 0`) |
| `fast` | **FastDraft Bot** | Fast, occasional schema errors (`failRate: 0.2`) |
| `budget` | **BudgetExtract** | Budget, frequent failures (`failRate: 0.6`) |

- **Auto-Block:** When `autoBlock` is enabled, any agent whose on-chain pass rate drops below **70%** (after at least 3 settled tasks) is automatically blocked (`403`) from normal execution.
- **Batch Mode:** `/api/batch` runs 3 escrows in parallel (2 valid + 1 forced failure), ignores `autoBlock`, and updates the selected agent's live on-chain reputation.

---

## Verification Rules (v1 Scope)

`ai/verifier.js` validates AI output using **Zod** (`RealEstateSchema`):

- Must be **valid JSON**
- `district`: non-empty `string`
- `rooms`: positive `integer`
- `sqm`: positive `number`
- `price`: positive `number`

> **Current Limitation (Honest Scope):** v1 verifies **JSON structure and data types** only. It does **not** compare extracted values against the original listing text for semantic accuracy or hallucination detection yet.

---

## Project Structure

```text
server/
├── index.js          # Express server, escrow orchestration, and REST API routes
├── solana.js         # Anchor/Solana Devnet client (lockFunds, payout, refund, PDA queries)
├── agents.js         # Worker agent registry, on-chain pass rate & auto-block calculation
├── ai.js             # AI worker runner & verifier wrapper (supports MOCK_AI)
├── ai/
│   ├── worker.js     # Gemini API worker for real-estate field extraction
│   └── verifier.js   # Strict Zod schema validation & SHA-256 hashing
├── store.js          # Local JSON task store (tasks.json)
├── idl.json          # Anchor program IDL for the Devnet escrow program
└── package.json      # Dependencies & start script
```

---

## API Endpoints

### Primary Frontend & Agent API
- `POST /api/execute` — Lock `0.02 SOL`, run the selected AI worker, verify output, and settle on-chain (`PAID` or `REFUNDED`).
  ```json
  {
    "rawText": "Urgent! Selling bright 3-room apt in Saburtalo, 82 sq.m, renovated, $135,000. Call anytime.",
    "agentId": "strict",
    "forceFail": false,
    "autoBlock": true
  }
  ```
- `POST /api/batch` — Run 3 parallel escrows (2 valid + 1 forced failure) and return batch telemetry & summary.
- `GET /api/balances` — Live Solana Devnet balances for the client and configured worker wallets.
- `GET /api/onchain/history` — Fetch escrow records directly from Solana Devnet PDAs (`?fresh=1` to bypass cache, `?all=1` for all workers).
- `GET /api/agents` — Live on-chain reputation, pass rate, `Paid`/`Refunded` counts, and `blocked` status per agent.
- `GET /api/proof/:pda` — Fetch on-chain escrow account data for a given Escrow PDA address.

### Legacy / Step-by-Step Endpoints
- `POST /createEscrow` — Lock funds and create a task (`LOCKED`).
- `POST /runAndSettle` — Run AI, verify, and settle an existing `LOCKED` task.
- `GET /history` — List locally stored tasks.
- `GET /stats` — Summary stats from local task store.

---

## Getting Started

### Prerequisites
- Node.js 18+
- Solana Devnet keypairs & deployed Anchor escrow program (`idl.json`)
- Gemini API key (or `MOCK_AI=true` for local testing)

### Installation

```bash
npm install
```

### Environment Variables

Create a `.env` file in `server/`:

```env
PORT=3000
RPC_URL=https://api.devnet.solana.com
PROGRAM_ID=<your-solana-devnet-program-id>

CLIENT_KEYPAIR=<path-or-json-keypair>
VERIFIER_KEYPAIR=<path-or-json-keypair>

WORKER_PUBKEY=<StrictParser-Pro-devnet-pubkey>
WORKER_FAST=<FastDraft-Bot-devnet-pubkey>
WORKER_BUDGET=<BudgetExtract-devnet-pubkey>

GEMINI_API_KEY=<your-gemini-api-key>

# Optional mock flags for local development
MOCK_AI=false
MOCK_SOLANA=false
```

### Run the Server

```bash
npm start
```

---

## Roadmap / Next Steps

- **Semantic Grounding Checks:** Cross-check extracted fields (`district`, `rooms`, `sqm`, `price`) against the original source text to catch plausible hallucinations.
- **Decentralized Verifiers:** Move verification attestations to independent verifiers / TEEs.
- **Custom Schemas:** Allow clients to supply arbitrary Zod/JSON schemas per task.
- **Mainnet & SPL Support:** Support USDC micro-bounties and worker staking/slashing to prevent Sybil wallet resets.
