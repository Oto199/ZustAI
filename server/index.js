import "dotenv/config";
import express from "express";
import cors from "cors";
import { PublicKey } from "@solana/web3.js";
import { lockFunds, payout, refund, explorer, explorerAddress, escrowAddress, clientAddress,
         solBalance, txFee, escrowRentSol, fetchEscrows, fetchEscrow, invalidateEscrows } from "./solana.js";
import { AGENTS, agentStats, agentName } from "./agents.js";
import { runWorker, verify } from "./ai.js";
import { addTask, getTask, updateTask, listTasks, stats } from "./store.js";

const app = express();
app.use(cors());
app.use(express.json());

// 1) Lock funds
app.post("/createEscrow", async (req, res) => {
  try {
    const { text, amountSol = 0.02 } = req.body;
    if (!text) return res.status(400).json({ error: "text required" });
    const taskId = Date.now();
    const sig = await lockFunds(taskId, amountSol);
    addTask({ taskId, text, amountSol, status: "LOCKED", lockTx: sig, createdAt: new Date().toISOString() });
    res.json({ taskId, status: "LOCKED", explorerLink: explorer(sig) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 2) Run AI -> verify -> settle
app.post("/runAndSettle", async (req, res) => {
  try {
    const { taskId, forceFail = false } = req.body;
    const task = getTask(taskId);
    if (!task) return res.status(404).json({ error: "task not found" });
    if (task.status !== "LOCKED") return res.status(409).json({ error: "already settled" });

    const rawOutput = await runWorker(task.text, forceFail);
    const { valid, hash, errors, data } = verify(rawOutput);
    const output = data ?? rawOutput;
    const sig = valid ? await payout(taskId, hash) : await refund(taskId, errors.join("; ") || "verification failed");
    const status = valid ? "PAID" : "REFUNDED";

    updateTask(taskId, { status, output, hash, errors, settleTx: sig, score: valid ? 100 : 0 });
    res.json({ status, output, hash, errors, explorerLink: explorer(sig) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 3) For Gio X's History screen
app.get("/history", (_, res) => res.json(listTasks()));
app.get("/stats", (_, res) => res.json(stats()));
// One-call endpoint for the Lovable frontend: lock -> AI -> verify -> settle
const SAMPLE = "Urgent! Selling bright 3-room apt in Saburtalo, 82 sq.m, renovated, $135,000. Call anytime.";
const httpError = (status, message) => Object.assign(new Error(message), { status });
let lastId = 0;
const newTaskId = () => (lastId = Math.max(Date.now(), lastId + 1));

async function runTask({ rawText, forceFail = false, taskType = "real_estate",
                         agentId = "strict", autoBlock = true, useAgentProfile = true }) {
  const agent = AGENTS[agentId];
  if (!agent) throw httpError(400, `unknown agent: ${agentId}`);
  const mock = process.env.MOCK_SOLANA === "true";
  if (!agent.pubkey && !mock) throw httpError(400, `${agent.name} has no wallet configured yet`);
  const workerPk = agent.pubkey ? new PublicKey(agent.pubkey) : undefined;

  if (autoBlock && agent.pubkey) {
    const s = agentStats(agent.pubkey, await fetchEscrows());
    if (s.blocked) throw httpError(403, `${agent.name} is auto-blocked: on-chain pass rate ${s.passRate}% is below 70%`);
  }

  const snap = async () => {
    try {
      const [c, w] = await Promise.all([solBalance(clientAddress()), solBalance(agent.pubkey)]);
      return { client: c, worker: w };
    } catch { return { client: null, worker: null }; }
  };
  const taskId = newTaskId();
  const before = await snap();

  const t0 = Date.now();
  const lockTx = await lockFunds(taskId, 0.02, workerPk);       // fixed amount
  const lockMs = Date.now() - t0;
  const afterLock = await snap();
  addTask({ taskId, text: rawText, taskType, agentId, amountSol: 0.02, status: "LOCKED",
            lockTx, createdAt: new Date().toISOString() });

  const hallucinate = Boolean(forceFail) || (useAgentProfile && Math.random() < agent.failRate);
  let rawOutput = null, result;
  try {
    rawOutput = await runWorker(rawText, hallucinate);
    result = verify(rawOutput);
  } catch (e) {
    result = { valid: false, hash: null, data: null, errors: [`Worker failed: ${e.message}`] };
  }
  const { valid, hash, errors, data } = result;

  const t1 = Date.now();
  const txSignature = valid
    ? await payout(taskId, hash, workerPk)
    : await refund(taskId, errors.join("; ") || "verification failed");
    const settleMs = Date.now() - t1;

    const status = valid ? "PAID" : "REFUNDED";
    const pda = escrowAddress(taskId);
    updateTask(taskId, { status, output: data ?? rawOutput, rawOutput, hash, errors,
                        settleTx: txSignature, score: valid ? 100 : 0, escrowPda: pda });
    invalidateEscrows();

    const afterSettle = await snap();
    const [lockFee, settleFee] = await Promise.all([txFee(lockTx), txFee(txSignature)]);

  return {
    taskId, passed: valid, status, data: data ?? null, rawOutput, sha256Hash: hash, errors,
    txSignature, explorerLink: explorer(txSignature),
    lockTx, lockLink: explorer(lockTx),
    escrowPda: pda, escrowLink: pda ? explorerAddress(pda) : null,
    simulatedHallucination: hallucinate && !forceFail,
    agent: { id: agent.id, name: agent.name, worker: agent.pubkey ?? null },
    balances: { before, afterLock, afterSettle },
    telemetry: { lockMs, settleMs, lockFeeSol: lockFee, settleFeeSol: settleFee,
                 totalFeeSol: lockFee + settleFee },
  };
}

app.post("/api/execute", async (req, res) => {
  const { rawText, forceFail, taskType, agentId, autoBlock = true } = req.body ?? {};
  if (!rawText || typeof rawText !== "string") return res.status(400).json({ error: "rawText required" });
  try { res.json(await runTask({ rawText, forceFail, taskType, agentId, autoBlock })); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// 3 escrows at once: 2 valid + 1 forced hallucination
app.post("/api/batch", async (req, res) => {
  const { rawText = SAMPLE, agentId = "strict" } = req.body ?? {};
  const t0 = Date.now();
  try {
    const results = await Promise.all([false, false, true].map(async (forceFail) => {
      try { return await runTask({ rawText, forceFail, agentId, autoBlock: false, useAgentProfile: false }); }
      catch (e) { return { error: e.message }; }
    }));
    const ok = results.filter((r) => !r.error);
    res.json({
      results,
      summary: {
        tasks: ok.length, instructions: ok.length * 2,
        paid: ok.filter((r) => r.passed).length, refunded: ok.filter((r) => !r.passed).length,
        totalMs: Date.now() - t0,
        totalFeeSol: ok.reduce((s, r) => s + r.telemetry.totalFeeSol, 0),
        rentDepositSol: ok.length * (await escrowRentSol().catch(() => 0.0023)),
      },
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Live wallet balances for the top bar
app.get("/api/balances", async (_, res) => {
  try {
    const client = clientAddress();
    const workers = await Promise.all(Object.values(AGENTS).filter((a) => a.pubkey).map(async (a) => ({
      id: a.id, name: a.name, address: a.pubkey, sol: await solBalance(a.pubkey),
      link: explorerAddress(a.pubkey) })));
    res.json({ client: { address: client, sol: await solBalance(client), link: client && explorerAddress(client) }, workers });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// HISTORY straight from Solana Devnet (PDAs of our Program ID)
app.get("/api/onchain/history", async (req, res) => {
  try {
    const escrows = await fetchEscrows(req.query.fresh === "1");
    const known = new Set(Object.values(AGENTS).map((a) => a.pubkey));
    const list = req.query.all === "1" ? escrows : escrows.filter((e) => known.has(e.worker));
    const local = new Map(listTasks().map((t) => [escrowAddress(t.taskId), t]));
    const rows = list.map((e) => {
      const t = local.get(e.escrowPda);
      return { ...e, escrowLink: explorerAddress(e.escrowPda), agent: agentName(e.worker),
               rawOutput: t?.rawOutput ?? null, errors: t?.errors ?? null,
               settleTx: t?.settleTx ?? null, createdAt: t?.createdAt ?? null };
    }).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    res.json({ source: "solana-devnet", programId: process.env.PROGRAM_ID, count: rows.length, rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// On-chain agent reputation + block status
app.get("/api/agents", async (_, res) => {
  try {
    const escrows = await fetchEscrows();
    res.json(Object.values(AGENTS).map((a) => ({
      id: a.id, name: a.name, worker: a.pubkey ?? null, configured: Boolean(a.pubkey),
      ...(a.pubkey ? agentStats(a.pubkey, escrows) : {}) })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Fallback for Verify Proof (the browser can also read the chain directly)
app.get("/api/proof/:pda", async (req, res) => {
  try { res.json(await fetchEscrow(req.params.pda)); }
  catch (e) { res.status(404).json({ error: "escrow not found on devnet" }); }
});

app.listen(process.env.PORT, () => console.log("ZustAI server on", process.env.PORT));