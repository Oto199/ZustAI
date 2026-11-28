import "dotenv/config";
import express from "express";
import cors from "cors";
import { lockFunds, payout, refund, explorer } from "./solana.js";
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

app.listen(process.env.PORT, () => console.log("ZustAI server on", process.env.PORT));