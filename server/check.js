import "dotenv/config";
import { Keypair, Connection, LAMPORTS_PER_SOL } from "@solana/web3.js";

const name = process.argv[2] || "CLIENT_KEYPAIR";
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env[name])));
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const bal = await conn.getBalance(kp.publicKey);
console.log(name, "address:", kp.publicKey.toBase58());
console.log("balance:", bal / LAMPORTS_PER_SOL, "SOL");