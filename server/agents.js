export const AGENTS = {
  strict: { id: "strict", name: "StrictParser Pro", pubkey: process.env.WORKER_PUBKEY, failRate: 0 },
  fast:   { id: "fast",   name: "FastDraft Bot",    pubkey: process.env.WORKER_FAST,   failRate: 0.2 },
  budget: { id: "budget", name: "BudgetExtract",    pubkey: process.env.WORKER_BUDGET, failRate: 0.6 },
};
// failRate = SIMULATED hallucination chance, tune for the demo

export const BLOCK_BELOW = 70;
export const MIN_SAMPLES = 3;

export const agentName = (addr) =>
  Object.values(AGENTS).find((a) => a.pubkey === addr)?.name ?? "Unknown worker";

export function agentStats(workerAddr, escrows) {
  const mine = escrows.filter((e) => e.worker === workerAddr);
  const paid = mine.filter((e) => e.status === "PAID").length;
  const refunded = mine.filter((e) => e.status === "REFUNDED").length;
  const settled = paid + refunded;
  const passRate = settled ? Math.round((paid / settled) * 1000) / 10 : null;
  return { total: mine.length, paid, refunded, passRate,
           blocked: settled >= MIN_SAMPLES && passRate < BLOCK_BELOW };
}