import { runWorkerAI } from "./ai/worker.js";
import { verifyOutput } from "./ai/verifier.js";

// MOCK_AI=true  -> Gio's offline mock worker (no Gemini call)
// MOCK_AI=false -> real Gemini call
export async function runWorker(text, forceFail = false) {
  const useMock = process.env.MOCK_AI === "true";
  return runWorkerAI(text, forceFail, useMock); // returns a raw JSON string
}

export function verify(rawOutput) {
  const r = verifyOutput(rawOutput);
  return { valid: r.passed, hash: r.sha256Hash, errors: r.errors, data: r.data };
}