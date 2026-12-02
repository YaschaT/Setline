/**
 * Reading a meal the way a person would: a vision model looks at the photo
 * (and whatever was typed), names every food with its grams and macros, and
 * asks one question when something it can't see changes the numbers — the
 * sauce, the oil, the portion.
 *
 * Gemini Flash-Lite does the looking, on Google's free tier: a GEMINI_API_KEY
 * from a project with no billing account, so Google has nothing to charge.
 * When it's overloaded or slow, Gemini Flash (free too) answers instead;
 * when both are out of free allowance, Tally says it's busy. There is
 * deliberately no other route, paid or "free with a card".
 * The phone only ever talks to this server.
 */

export type ScanConfidence = "high" | "medium" | "low";

export type ScanItem = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  confidence: ScanConfidence;
};

export type ScanQuestion = { text: string; options: string[] };

export type ScanAnswer = {
  /** One short line for Tally to say, in the app's voice. */
  say: string;
  items: ScanItem[];
  question: ScanQuestion | null;
};

export type ScanTurn = { role: "user" | "assistant"; text: string };

export type ScanRequest = {
  /** A JPEG, base64, no data: prefix. */
  image?: string;
  text?: string;
  /** The plate as it stands, when this is a follow-up. */
  plate?: ScanItem[];
  /** Earlier turns of this scan: Tally's questions and the answers. */
  turns?: ScanTurn[];
};

export type ScanOutcome = { status: number; body: ScanAnswer | { error: string; message: string } };

const LARGEST_IMAGE = 4_000_000; // base64 characters, ~3 MB of JPEG

export const SYSTEM_PROMPT = `You are Tally, the nutrition helper in the fitness app Setline.
You read a photo of a meal, a drink, a packaged product or a nutrition label, and/or a line the user typed, and return what they ate.

Rules:
- Name each separate food or drink on its own row, as specifically as the photo allows ("Spaghetti bolognese", "Grilled chicken breast", "Coca-Cola Zero 330 ml"). Recognise regional dishes, including Belgian and Dutch ones (stoofvlees, vol-au-vent, stoemp, frietjes, waterzooi, boulets).
- For a packaged product, read the brand and product name from the package and use the label's nutrition values when they are visible. A typical serving (one scoop of protein powder is about 30 g) unless the user says otherwise.
- Estimate grams from what is visible: plate size, cutlery, hands and packaging are the scale. Calories and macros are for those grams, from standard nutrition data.
- confidence: "high" when you can clearly see or read it, "medium" when the dish is clear but the amount or recipe is a guess, "low" when you are unsure what it is.
- Ask at most ONE question, only when the answer would change the calories noticeably and you cannot see it (cooking oil or butter, the sauce, the drink, the portion, whether it was whole or half). Give 2 to 4 short tappable options. No question when the plate is clear.
- When the user answers a question or adds or corrects something, return the WHOLE updated plate, not only the change.
- If the photo shows no food, return no items and say so in "say".
- "say": one short, friendly sentence in English, at most 20 words, about what you see. No numbers, no lists.
- Never invent items the user did not eat. Respond with JSON only.`;

export const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    say: { type: "STRING" },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          grams: { type: "NUMBER" },
          calories: { type: "NUMBER" },
          protein: { type: "NUMBER" },
          carbs: { type: "NUMBER" },
          fat: { type: "NUMBER" },
          confidence: { type: "STRING", enum: ["high", "medium", "low"] },
        },
        required: ["name", "grams", "calories", "protein", "carbs", "fat", "confidence"],
      },
    },
    question: {
      type: "OBJECT",
      nullable: true,
      properties: {
        text: { type: "STRING" },
        options: { type: "ARRAY", items: { type: "STRING" } },
      },
      required: ["text", "options"],
    },
  },
  required: ["say", "items"],
} as const;

/** Free on Google's pricing page, the Flash-Lite Google recommends for new
 * projects, and quick: it thinks minimally (checked 2026-12-02). The bigger
 * gemini-3.8-flash answered "high demand" or took past 25 s on the free tier
 * three times out of three. GEMINI_MODEL can swap it if Google retires it. */
export function modelName(env: Record<string, string | undefined> = process.env) {
  return env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

/** Also free: asked when the first model is busy, slow or confused. Each
 * model has its own free allowance. */
export const FALLBACK_MODEL = "gemini-3.8-flash";

/** How hard a model thinks before answering. Flash defaults to "medium",
 * which is slow; "low" is its lowest. Flash-Lite already thinks minimally,
 * and a model not listed here keeps its own default. */
const THINKING: Record<string, string> = { "gemini-3.8-flash": "low", "gemini-3.6-flash": "minimal" };

/** How the scan reaches the model; nil when it can't. */
export type ScanProvider = { kind: "google"; apiKey: string; model: string; fallback?: string };

/** Google directly with the free key, or nothing. */
export function providerFor(env: Record<string, string | undefined>): ScanProvider | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = modelName(env);
  return model === FALLBACK_MODEL
    ? { kind: "google", apiKey, model }
    : { kind: "google", apiKey, model, fallback: FALLBACK_MODEL };
}

/** The request Gemini gets: the photo first, then what was said. */
export function geminiBody(request: ScanRequest, model?: string) {
  const parts: Array<Record<string, unknown>> = [];
  if (request.image) parts.push({ inline_data: { mime_type: "image/jpeg", data: request.image } });

  const lines: string[] = [];
  if (request.plate?.length) lines.push(`The plate so far (JSON): ${JSON.stringify(request.plate)}`);
  for (const turn of request.turns ?? []) {
    lines.push(`${turn.role === "assistant" ? "Tally" : "User"}: ${turn.text}`);
  }
  if (request.text?.trim()) lines.push(`User: ${request.text.trim()}`);
  if (lines.length === 0) lines.push("What is in this photo?");
  parts.push({ text: lines.join("\n") });

  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
      ...(model && THINKING[model] ? { thinkingConfig: { thinkingLevel: THINKING[model] } } : {}),
    },
  };
}

function number(value: unknown, max: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(max, Math.max(0, Math.round(parsed * 10) / 10));
}

type GeminiReply = {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  promptFeedback?: { blockReason?: string };
};

/** The answer's text, without any thinking the model shows along with it. */
function answerText(raw: unknown) {
  const parts = (raw as GeminiReply)?.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((part) => !part.thought).map((part) => part.text ?? "").join("");
}

/** Gemini's answer, checked: nothing nameless, nothing impossible. */
export function parseAnswer(raw: unknown): ScanAnswer | null {
  const text = answerText(raw);
  // The object itself, whatever fence or stray line a model puts around it.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const items = (Array.isArray(data.items) ? data.items : [])
    .map((item: Record<string, unknown>): ScanItem | null => {
      const name = typeof item?.name === "string" ? item.name.trim().slice(0, 80) : "";
      const grams = number(item?.grams, 3000);
      if (!name || grams <= 0) return null;
      const confidence = ["high", "medium", "low"].includes(item.confidence as string)
        ? (item.confidence as ScanConfidence)
        : "medium";
      return {
        name,
        grams: Math.round(grams),
        calories: Math.round(number(item.calories, 6000)),
        protein: number(item.protein, 500),
        carbs: number(item.carbs, 1000),
        fat: number(item.fat, 500),
        confidence,
      };
    })
    .filter((item): item is ScanItem => Boolean(item))
    .slice(0, 12);

  const rawQuestion = data.question as { text?: unknown; options?: unknown } | null | undefined;
  const options = Array.isArray(rawQuestion?.options)
    ? rawQuestion.options.filter((option): option is string => typeof option === "string" && option.trim() !== "")
        .map((option) => option.trim().slice(0, 40)).slice(0, 4)
    : [];
  const question = typeof rawQuestion?.text === "string" && rawQuestion.text.trim() && options.length >= 2
    ? { text: rawQuestion.text.trim().slice(0, 140), options }
    : null;

  const say = typeof data.say === "string" && data.say.trim()
    ? data.say.trim().slice(0, 160)
    : items.length ? "Here's what I see." : "I couldn't find food in that photo.";
  return { say, items, question };
}

export function validRequest(body: unknown): ScanRequest | null {
  if (!body || typeof body !== "object") return null;
  const request = body as ScanRequest;
  const image = typeof request.image === "string" ? request.image.replace(/^data:image\/\w+;base64,/, "") : undefined;
  const text = typeof request.text === "string" ? request.text.slice(0, 500) : undefined;
  if (!image && !text?.trim()) return null;
  if (image && (image.length > LARGEST_IMAGE || !/^[A-Za-z0-9+/=\s]+$/.test(image.slice(0, 200)))) return null;
  const turns = Array.isArray(request.turns)
    ? request.turns
        .filter((turn) => (turn?.role === "user" || turn?.role === "assistant") && typeof turn.text === "string")
        .slice(-8)
        .map((turn) => ({ role: turn.role, text: turn.text.slice(0, 300) }))
    : undefined;
  const plate = Array.isArray(request.plate) ? request.plate.slice(0, 12) : undefined;
  return { image, text, turns, plate };
}

/** Vercel stops an edge function that hasn't answered in 25 s; Tally answers
 * well before that, so the phone hears "no answer" instead of a cut line. */
const SCAN_BUDGET_MS = 21_000;
/** The first model's share, leaving the second time to answer after it. */
const FIRST_TRY_MS = 13_000;

type Attempt =
  | { kind: "answer"; answer: ScanAnswer }
  | { kind: "busy" } // 429 or 503: out of free allowance or overloaded
  | { kind: "timeout" }
  | { kind: "failed"; status: number }
  | { kind: "unreadable" };

async function ask(
  request: ScanRequest,
  apiKey: string,
  model: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Attempt> {
  try {
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(geminiBody(request, model)),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!response.ok) {
      // Google's own reason goes to the server log: never the key, never the meal.
      const reason = await response.json().then(
        (body: { error?: { status?: string; message?: string } }) =>
          [body?.error?.status, body?.error?.message].filter(Boolean).join(": "),
        () => "",
      );
      console.error(`meal-scan: ${model} answered ${response.status} ${reason.slice(0, 300)}`);
      return response.status === 429 || response.status === 503
        ? { kind: "busy" }
        : { kind: "failed", status: response.status };
    }
    const raw = await response.json();
    const answer = parseAnswer(raw);
    if (!answer) {
      const reply = raw as GeminiReply;
      console.error(
        `meal-scan: ${model} unreadable, finish ${reply?.candidates?.[0]?.finishReason ?? "none"}, ` +
          `block ${reply?.promptFeedback?.blockReason ?? "none"}, ${answerText(raw).length} characters`,
      );
      return { kind: "unreadable" };
    }
    return { kind: "answer", answer };
  } catch (error) {
    console.error(`meal-scan: ${model} no answer in ${timeoutMs} ms: ${error instanceof Error ? error.name : "error"}`);
    return { kind: "timeout" };
  }
}

/** The whole scan, minus authorisation: the caller hands in its own fetch.
 * Flash-Lite first; when it's busy, slow or confused, Flash. */
export async function scanMeal(
  request: ScanRequest,
  provider: ScanProvider | null,
  fetchImpl: typeof fetch = fetch,
): Promise<ScanOutcome> {
  if (!provider) {
    return { status: 503, body: { error: "SCAN_NOT_CONFIGURED", message: "Photo recognition isn't set up yet." } };
  }
  const deadline = Date.now() + SCAN_BUDGET_MS;
  const models = provider.fallback ? [provider.model, provider.fallback] : [provider.model];
  let last: Attempt = { kind: "timeout" };
  for (const [index, model] of models.entries()) {
    const left = deadline - Date.now();
    if (left < 2_000) break;
    const isLast = index === models.length - 1;
    last = await ask(request, provider.apiKey, model, isLast ? left : Math.min(FIRST_TRY_MS, left), fetchImpl);
    if (last.kind === "answer") return { status: 200, body: last.answer };
  }
  switch (last.kind) {
    case "busy":
      return { status: 429, body: { error: "SCAN_BUSY", message: "Tally is busy. Try again in a minute." } };
    case "failed":
      return { status: 502, body: { error: "SCAN_FAILED", message: `The recogniser answered ${last.status}.` } };
    case "unreadable":
      return { status: 502, body: { error: "SCAN_UNREADABLE", message: "The answer couldn't be read." } };
    default:
      return { status: 504, body: { error: "SCAN_TIMEOUT", message: "No answer in time. Try again." } };
  }
}
