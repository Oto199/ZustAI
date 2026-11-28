import { z } from "zod";
import { createHash } from "node:crypto";

const RealEstateSchema = z.object({
  district: z.string().min(1, "District must be a non-empty string"),
  rooms: z.number().int().positive("Rooms must be a positive integer"),
  sqm: z.number().positive("Square meters must be a positive number"),
  price: z.number().positive("Price must be a positive number"),
});

export function verifyOutput(rawOutput) {
  const sha256Hash = createHash("sha256")
    .update(rawOutput, "utf8")
    .digest("hex");

  const sha256Bytes = Array.from(Buffer.from(sha256Hash, "hex"));

  let parsed;
  try {
    parsed = JSON.parse(rawOutput);
  } catch {
    return {
      passed: false,
      data: null,
      rawOutput,
      sha256Hash,
      sha256Bytes,
      errors: ["Output is not valid JSON"],
    };
  }

  const validation = RealEstateSchema.safeParse(parsed);

  if (!validation.success) {
    const errors = validation.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`
    );
    return {
      passed: false,
      data: parsed,
      rawOutput,
      sha256Hash,
      sha256Bytes,
      errors,
    };
  }

  return {
    passed: true,
    data: validation.data,
    rawOutput,
    sha256Hash,
    sha256Bytes,
    errors: [],
  };
}
