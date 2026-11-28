import anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import fs from "fs";

const { AnchorProvider, Program, Wallet, BN } = anchor;

const MOCK = process.env.MOCK_SOLANA === "true";
const FALLBACK_FEE_SOL = 5000 / LAMPORTS_PER_SOL;
export const explorer = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddress = (a) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
const fakeSig = () => "MOCK" + Math.random().toString(36).slice(2, 14);

const loadKeypair = (s) => {
  s = s.trim();
  const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s)) : anchor.utils.bytes.bs58.decode(s);
  return Keypair.fromSecretKey(bytes);
};

let program, client, verifier, defaultWorker, connection;
if (!MOCK) {
  client = loadKeypair(process.env.CLIENT_KEYPAIR);
  verifier = loadKeypair(process.env.VERIFIER_KEYPAIR);
  defaultWorker = new PublicKey(process.env.WORKER_PUBKEY);
  connection = new Connection(process.env.RPC_URL || "https://api.devnet.solana.com", "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(verifier), { commitment: "confirmed" });
  const idl = JSON.parse(fs.readFileSync("./idl.json", "utf8"));
  program = new Program(idl, new PublicKey(process.env.PROGRAM_ID), provider);
}

export const clientAddress = () => (client ? client.publicKey.toBase58() : null);

// Oto's seeds: ["escrow", client, task_id]
const pda = (taskId) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("escrow"), client.publicKey.toBuffer(), Buffer.from(String(taskId))],
    program.programId
  )[0];
export const escrowAddress = (taskId) => (MOCK ? null : pda(taskId).toBase58());

export async function lockFunds(taskId, sol, workerPk = defaultWorker) {
  if (MOCK) return fakeSig();
  return program.methods
    .createEscrow(String(taskId), new BN(Math.round(sol * LAMPORTS_PER_SOL)))
    .accounts({ escrow: pda(taskId), client: client.publicKey, worker: workerPk,
                verifier: verifier.publicKey, systemProgram: SystemProgram.programId })
    .signers([client]).rpc();
}

export async function payout(taskId, proofHash, workerPk = defaultWorker) {
  if (MOCK) return fakeSig();
  return program.methods.settlePayout(proofHash)
    .accounts({ escrow: pda(taskId), worker: workerPk, verifier: verifier.publicKey }).rpc();
}

export async function refund(taskId, reason) {
  if (MOCK) return fakeSig();
  return program.methods.refundClient(String(reason).slice(0, 100))
    .accounts({ escrow: pda(taskId), client: client.publicKey, verifier: verifier.publicKey }).rpc();
}

// ---------- telemetry + on-chain reads ----------
export async function solBalance(address) {
  if (MOCK || !address) return 0;
  return (await connection.getBalance(new PublicKey(address))) / LAMPORTS_PER_SOL;
}

export async function txFee(sig) {
  if (MOCK) return FALLBACK_FEE_SOL;
  try {
    const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    return (tx?.meta?.fee ?? 5000) / LAMPORTS_PER_SOL;
  } catch { return FALLBACK_FEE_SOL; }
}

export async function escrowRentSol() {
  if (MOCK) return 0;
  return (await connection.getMinimumBalanceForRentExemption(250)) / LAMPORTS_PER_SOL;
}

const STATUS = { 0: "LOCKED", 1: "PAID", 2: "REFUNDED" };
const toRow = (publicKey, a) => {
  const status = STATUS[a.status] ?? "UNKNOWN";
  const text = a.proofHash || "";   // on-chain this field holds the hash (paid) or the reason (refunded)
  return {
    escrowPda: publicKey.toBase58(),
    client: a.client.toBase58(),
    worker: a.worker.toBase58(),
    verifier: a.verifier.toBase58(),
    amountSol: a.amount.toNumber() / LAMPORTS_PER_SOL,
    rawStatus: a.status,
    status,
    proofHash: status === "PAID" ? text : "",
    refundReason: status === "REFUNDED" ? text : "",
  };
};

let cache = { at: 0, rows: [] };
export const invalidateEscrows = () => { cache.at = 0; };
export async function fetchEscrows(fresh = false) {
  if (MOCK) return [];
  if (!fresh && Date.now() - cache.at < 5000) return cache.rows;
  const all = await program.account.escrowAccount.all();
  cache = { at: Date.now(), rows: all.map(({ publicKey, account }) => toRow(publicKey, account)) };
  return cache.rows;
}

export async function fetchEscrow(pdaStr) {
  const pk = new PublicKey(pdaStr);
  return toRow(pk, await program.account.escrowAccount.fetch(pk));
}