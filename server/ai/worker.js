import "dotenv/config";

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = "gemini-3.5-flash-lite";
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

export async function runWorkerAI(rawText, forceFail = false, useMock = false) {
  // 1. Demo switch: force a hallucination / broken output to trigger auto-refund
  if (forceFail) {
    return JSON.stringify({
      district: "Vake",
      rooms: "three bedrooms maybe?", // Invalid: must be a number
      sqm: -50,                       // Invalid: must be positive
      // Invalid: missing required "price" field
    });
  }

  // 2. Offline backup for the live pitch in case Wi-Fi drops
  if (useMock) {
    await new Promise((r) => setTimeout(r, 300));
    return JSON.stringify({
      district: "Saburtalo",
      rooms: 3,
      sqm: 82,
      price: 135000,
    });
  }

  // 3. Real Gemini API call (Native endpoint for AQ. keys)
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: `Extract real estate details into a JSON object with EXACTLY these 4 keys:
- district (non-empty string)
- rooms (positive integer)
- sqm (positive number)
- price (positive number, in USD)
Return ONLY valid JSON with no extra text.`,
          },
        ],
      },
      contents: [
        {
          parts: [{ text: rawText }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${errText}`);
  }

  const json = await response.json();
  return json.candidates[0].content.parts[0].text;
}
