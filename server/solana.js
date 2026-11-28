import anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import fs from "fs";

const { AnchorProvider, Program, Wallet, BN } = anchor;

const MOCK = process.env.MOCK_SOLANA === "true";
export const explorer = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const fakeSig = () => "MOCK" + Math.random().toString(36).slice(2, 14);

// accepts either a JSON array "[12,34,...]" or a base58 private key string
const loadKeypair = (s) => {
  s = s.trim();
  const bytes = s.startsWith("[")
    ? Uint8Array.from(JSON.parse(s))
    : anchor.utils.bytes.bs58.decode(s);
  return Keypair.fromSecretKey(bytes);
};

let program, client, verifier, workerPk;
if (!MOCK) {
  client = loadKeypair(process.env.CLIENT_KEYPAIR);
  verifier = loadKeypair(process.env.VERIFIER_KEYPAIR);
  workerPk = new PublicKey(process.env.WORKER_PUBKEY);
  const connection = new Connection(process.env.RPC_URL || "https://api.devnet.solana.com", "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(verifier), { commitment: "confirmed" });
  const idl = JSON.parse(fs.readFileSync("./idl.json", "utf8"));
  program = new Program(idl, new PublicKey(process.env.PROGRAM_ID), provider);
}

const escrowPda = (taskId) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("escrow"), client.publicKey.toBuffer(), Buffer.from(String(taskId))],
    program.programId
  )[0];

export async function lockFunds(taskId, sol) {
  if (MOCK) return fakeSig();
  const lamports = Math.round(sol * LAMPORTS_PER_SOL);
  return program.methods
    .createEscrow(String(taskId), new BN(lamports))
    .accounts({
      escrow: escrowPda(taskId),
      client: client.publicKey,
      worker: workerPk,
      verifier: verifier.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .signers([client])
    .rpc();
}

export async function payout(taskId, proofHash) {
  if (MOCK) return fakeSig();
  return program.methods
    .settlePayout(proofHash)
    .accounts({ escrow: escrowPda(taskId), worker: workerPk, verifier: verifier.publicKey })
    .rpc();
}

export async function refund(taskId, reason) {
  if (MOCK) return fakeSig();
  return program.methods
    .refundClient(String(reason).slice(0, 100))
    .accounts({ escrow: escrowPda(taskId), client: client.publicKey, verifier: verifier.publicKey })
    .rpc();
}