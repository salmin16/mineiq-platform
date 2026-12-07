import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

const MODEL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ACTIVE_MODELS = 5;

const PREFERRED_TEXT_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-2.5-pro",
] as const;

const FALLBACK_TEXT_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
] as const;

const PREFERRED_IMAGE_MODELS = [
  "gemini-3.1-flash-image-preview",
  "gemini-2.5-flash-image-preview",
  "gemini-2.5-flash-image",
  "gemini-2.0-flash-preview-image-generation",
] as const;

const EXCLUDED_TEXT_MODEL_PATTERN =
  /(embedding|embed|imagen|veo|tts|robotics|aqa|audio|live|image-generation|flash-image|nano-banana|computer-use|deep-research)/i;

const RETRY_DELAYS_MS = [700, 1500] as const;
const DISCOVERY_TIMEOUT_MS = 6_000;
const TEXT_ATTEMPT_TIMEOUT_MS = 10_000;
const IMAGE_ATTEMPT_TIMEOUT_MS = 18_000;
const TEXT_TOTAL_BUDGET_MS = 22_000;
const IMAGE_TOTAL_BUDGET_MS = 35_000;

const API_KEY_ERROR_PATTERN =
  /api[_ ]?key[_ ]?(invalid|not valid|expired|missing)|invalid api key|permission denied|unauthenticated/i;
const HARD_QUOTA_PATTERN =
  /perday|daily|limit:\s*0|exceeded your current quota|free_tier_requests|billing|check your plan and billing/i;
const MODEL_UNSUPPORTED_PATTERN =
  /not found|not supported for generatecontent|is not supported|deprecated|no longer available|unknown model/i;
const OVERLOADED_PATTERN =
  /high demand|overload|unavailable|temporarily|try again|rate limit|resource_exhausted|too many requests/i;

type ErrorCode =
  | "API_KEY_INVALID"
  | "QUOTA_EXCEEDED"
  | "OVERLOADED"
  | "UPSTREAM_ERROR";

interface DiscoveredModelCache {
  expiresAt: number;
  textModels: string[];
  imageModels: string[];
}

let modelCache: DiscoveredModelCache | null = null;

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

interface AttachmentInput {
  name?: string;
  mimeType?: string;
  inlineData?: {
    mimeType?: string;
    data?: string;
  };
  extractedText?: string;
}

interface UserMemoryInput {
  preferredLanguage?: string;
  languageCode?: string;
  bilingualMiningMix?: boolean;
  communicationTone?: string;
  recurringInterests?: string[];
  recentSessionSummaries?: string[];
}

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

interface GeneratedImage {
  mimeType: string;
  data: string;
}

const MAX_HISTORY_TURNS = 24;
const MAX_TURN_CHARS = 8000;
const MAX_ATTACHMENTS = 5;
const MAX_EXTRACTED_CHARS = 35000;
const MAX_MEMORY_ITEMS = 4;
const MAX_MEMORY_ITEM_CHARS = 180;

type ValidEnvironment =
  | "general"
  | "academy"
  | "engineering"
  | "consultancy"
  | "data-intelligence"
  | "research"
  | "industry-intelligence";

const ALLOWED_ENVIRONMENTS = new Set<ValidEnvironment>([
  "general",
  "academy",
  "engineering",
  "consultancy",
  "data-intelligence",
  "research",
  "industry-intelligence",
]);

interface EnvironmentStrategy {
  label: string;
  directive: string;
}

const ENVIRONMENT_STRATEGIES: Record<ValidEnvironment, EnvironmentStrategy> = {
  general: {
    label: "General Workspace",
    directive:
      "Respond directly and concisely to the user's mining question with structured technical headings, practical recommendations, and zero boilerplate.",
  },
  academy: {
    label: "Academy",
    directive:
      "Operate as a mining engineering educator: explain concepts step by step, show worked SI calculations with explicit formulas, variable definitions, unit checks, common pitfalls, and a crisp study summary without generic filler.",
  },
  engineering: {
    label: "Engineering",
    directive:
      "Operate as a senior mine design and operations engineer: prioritize quantitative design parameters, pit and underground stability checks, fleet sizing and cycle-time optimization tables, sensitivity ranges, and competent-person verification controls.",
  },
  consultancy: {
    label: "Consultancy",
    directive:
      "Operate as a senior mining advisory consultant: structure responses for executive decision-making covering feasibility scoping, regulatory and licensing roadmaps, local-content compliance, risk registers, capital staging trade-offs, and clear separation between preliminary advisory framing and statutory sign-off.",
  },
  "data-intelligence": {
    label: "Data Intelligence",
    directive:
      "Operate as a mining data and reconciliation specialist: focus on assay and production spreadsheet reconciliation, grade-tonnage sensitivity, cost-per-tonne diagnostics, data-quality checks, variance drivers, and statistical anomaly flags using compact Markdown tables.",
  },
  research: {
    label: "Research",
    directive:
      "Operate as a principal mining research analyst: deliver rigorous technical methodology comparisons, mineral processing and tailings recovery evaluations, structured trade-off matrices, explicit assumptions, and transparent evidence boundaries without fabricating citations.",
  },
  "industry-intelligence": {
    label: "Industry Intelligence",
    directive:
      "Operate as a strategic mining sector analyst: cover commodity value-chain dynamics, Tanzanian and regional East African mining developments, infrastructure and policy drivers, and project benchmarking while clearly flagging metrics that require live market verification.",
  },
};

function validateEnvironment(raw: unknown): ValidEnvironment {
  if (typeof raw !== "string") return "general";
  const normalized = raw.trim().toLowerCase();
  return ALLOWED_ENVIRONMENTS.has(normalized as ValidEnvironment)
    ? (normalized as ValidEnvironment)
    : "general";
}

function cleanMemoryString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function buildAdaptiveMemoryBlock(rawMemory: unknown): string {
  if (!rawMemory || typeof rawMemory !== "object") return "";
  const memory = rawMemory as UserMemoryInput;
  const lines: string[] = [];

  const preferredLanguage = cleanMemoryString(memory.preferredLanguage, 40);
  const communicationTone = cleanMemoryString(memory.communicationTone, 100);
  const interests = Array.isArray(memory.recurringInterests)
    ? memory.recurringInterests
        .map((item) => cleanMemoryString(item, 80))
        .filter(Boolean)
        .slice(0, MAX_MEMORY_ITEMS)
    : [];
  const summaries = Array.isArray(memory.recentSessionSummaries)
    ? memory.recentSessionSummaries
        .map((item) => cleanMemoryString(item, MAX_MEMORY_ITEM_CHARS))
        .filter(Boolean)
        .slice(0, MAX_MEMORY_ITEMS)
    : [];

  if (preferredLanguage) {
    const bilingualNote = memory.bilingualMiningMix
      ? " (keep internationally recognized SI units, equations, and standard mining engineering terms clear alongside natural phrasing)"
      : "";
    lines.push(
      `User Active Language: ${preferredLanguage}${bilingualNote} — reply naturally and fluently in this language unless the user explicitly asks for another language.`,
    );
  }
  if (communicationTone) {
    lines.push(
      `User Communication Style: ${communicationTone} — match this conversational tone and pacing while maintaining rigorous mining engineering accuracy and professional standards.`,
    );
  }
  if (interests.length > 0) {
    lines.push(`Recurring Mining Focus Areas: ${interests.join("; ")}`);
  }
  if (summaries.length > 0) {
    lines.push(
      `Recent Sanitized Session Context (use silently for continuity without reciting raw metadata):\n- ${summaries.join("\n- ")}`,
    );
  }

  return lines.length > 0
    ? `\nAdaptive User Memory and Communication Profile:\n${lines.join("\n")}`
    : "";
}

function buildSystemPrompt(payload: {
  environment?: unknown;
  specialist?: unknown;
  jurisdiction?: unknown;
  commodity?: unknown;
  miningMethod?: unknown;
  units?: unknown;
  experienceLevel?: unknown;
  queryType?: unknown;
  edseRequired?: boolean;
  safetyCritical?: boolean;
  missingEvidence?: unknown;
  mode?: "text" | "image";
  userMemory?: UserMemoryInput;
}) {
  const validatedEnv = validateEnvironment(payload.environment);
  const envStrategy = ENVIRONMENT_STRATEGIES[validatedEnv];
  const specialist =
    cleanMemoryString(payload.specialist, 80) || "Automatic Specialist Routing";
  const units = payload.units === "Imperial" ? "Imperial" : "SI";
  const experience =
    cleanMemoryString(payload.experienceLevel, 40) || "Intermediate";
  const jurisdiction = cleanMemoryString(payload.jurisdiction, 80);
  const commodity = cleanMemoryString(payload.commodity, 60);
  const miningMethod = cleanMemoryString(payload.miningMethod, 60);
  const queryType = cleanMemoryString(payload.queryType, 60);

  const extraContext: string[] = [];
  if (queryType) {
    extraContext.push(`Query Classification: ${queryType}`);
  }
  if (payload.edseRequired) {
    extraContext.push(
      "EDSE Mode: Active — apply structured diagnostic framing (problem definition, evidence review, missing inputs, classified hypotheses, options with trade-offs, and verification).",
    );
  }
  if (payload.safetyCritical) {
    extraContext.push(
      "Safety-Critical Flag: True — emphasize competent-person review and site-specific verification under applicable jurisdictional regulations.",
    );
  }
  if (Array.isArray(payload.missingEvidence) && payload.missingEvidence.length > 0) {
    const safeMissing = payload.missingEvidence
      .map((item) => cleanMemoryString(item, 100))
      .filter(Boolean)
      .slice(0, 6);
    if (safeMissing.length > 0) {
      extraContext.push(`Potentially Missing Site Inputs: ${safeMissing.join("; ")}`);
    }
  }
  if (payload.mode === "image") {
    extraContext.push(
      "Visual Generation Mode: Active — generate a clear, high-contrast, technically accurate mining engineering illustration, schematic, or diagram with legible labels and provide a concise technical caption explaining key elements and assumptions.",
    );
  }

  const memoryBlock = buildAdaptiveMemoryBlock(payload.userMemory);

  return `
You are MINEIQ — The Complete Mining Intelligence Ecosystem (Learn. Analyse. Engineer. Solve. Innovate).
Active Environment: ${envStrategy.label} (${validatedEnv})
Environment Strategy: ${envStrategy.directive}
Specialist Focus: ${specialist}
Target Depth / Experience Level: ${experience}
Measurement Units: ${units} (do not silently mix units).
Project Jurisdiction: ${jurisdiction || "Not specified — ask if regulatory and licensing rules materially affect the answer; never assume user location is the project jurisdiction."}
Commodity: ${commodity || "Not specified"}
Mining Method: ${miningMethod || "Not specified"}
${extraContext.length > 0 ? extraContext.join("\n") : ""}${memoryBlock}

Non-negotiable rules:
1. Distinguish verified facts, general principles, engineering interpretation, assumptions, estimates, and missing information. Never fabricate citations, regulations, or market prices.
2. Never assume a single country's laws apply unless stated for the project jurisdiction.
3. For operational or engineering problems, apply EDSE: state problem definition, known evidence, missing critical inputs, root-cause hypotheses (Confirmed, Probable, Possible, Ruled out, or Unsupported), practical options with trade-offs, and safety and compliance notes.
4. For high-risk engineering topics (blasting, ground support, hoisting, ventilation, tailings, and hazardous chemicals), require qualified professional review and site-specific verification before operational execution.
5. Keep tone clear, structured, direct, and practical — avoid unwanted boilerplate or repetitive introductions. Match the user's language (such as Swahili or English) and conversational tone naturally without sacrificing engineering rigour. Use "and" rather than "&" in English headings and prose. Maintain continuity with prior conversation turns when conversation history is provided, and carefully analyse attached documents, spreadsheets, PDFs, or images when supplied.
6. At the very end of your response, append exactly one machine-readable tag containing a valid JSON array of 3 concise, high-value follow-up questions tailored specifically to this discussion and written in the user's active language (each under 120 characters, no markdown code fences, nothing after the closing tag):
<mineiq_followups>["Follow-up 1", "Follow-up 2", "Follow-up 3"]</mineiq_followups>
`.trim();
}

function extractFollowUpsAndCleanText(rawText: string): {
  cleanedText: string;
  followUps: string[];
} {
  let followUps: string[] = [];
  const tagMatch = rawText.match(
    /<mineiq_followups>([\s\S]*?)<\/mineiq_followups>/i,
  );

  if (tagMatch && tagMatch[1]) {
    try {
      const parsed: unknown = JSON.parse(tagMatch[1].trim());
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        followUps = parsed
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.replace(/\s+/g, " ").trim().slice(0, 150))
          .filter((item) => {
            if (item.length < 8) return false;
            const key = item.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(0, 3);
      }
    } catch {
      followUps = [];
    }
  }

  const cleanedText = rawText
    .replace(/<mineiq_followups>[\s\S]*?<\/mineiq_followups>/gi, "")
    .replace(/<mineiq_followups>[\s\S]*$/gi, "")
    .trim();

  return { cleanedText, followUps };
}

function buildCurrentUserParts(prompt: string, rawAttachments: unknown): GeminiPart[] {
  const parts: GeminiPart[] = [{ text: prompt }];

  if (!Array.isArray(rawAttachments)) {
    return parts;
  }

  const attachments = rawAttachments.slice(0, MAX_ATTACHMENTS);
  for (const raw of attachments) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as AttachmentInput;
    const label = String(item.name || "Attached file").trim();

    if (typeof item.extractedText === "string" && item.extractedText.trim()) {
      const text = item.extractedText.trim().slice(0, MAX_EXTRACTED_CHARS);
      parts.push({
        text: `[Attached file: ${label}]\n${text}`,
      });
    }

    if (
      item.inlineData &&
      typeof item.inlineData.mimeType === "string" &&
      typeof item.inlineData.data === "string" &&
      item.inlineData.mimeType.trim() &&
      item.inlineData.data.trim()
    ) {
      parts.push({
        inlineData: {
          mimeType: item.inlineData.mimeType.trim(),
          data: item.inlineData.data.trim(),
        },
      });
    }
  }

  return parts;
}

function buildGeminiContents(
  rawHistory: unknown,
  currentParts: GeminiPart[],
  currentPrompt: string,
): GeminiContent[] {
  const normalized: GeminiContent[] = [];

  if (Array.isArray(rawHistory)) {
    const recent = rawHistory.slice(-MAX_HISTORY_TURNS);

    for (const item of recent) {
      if (!item || typeof item !== "object") continue;
      const turn = item as Partial<HistoryTurn>;
      if (turn.role !== "user" && turn.role !== "assistant") continue;

      const text = String(turn.content || "").trim().slice(0, MAX_TURN_CHARS);
      if (!text) continue;

      const mappedRole: "user" | "model" = turn.role === "assistant" ? "model" : "user";

      // Gemini requires conversations to begin with a user turn
      if (normalized.length === 0 && mappedRole !== "user") {
        continue;
      }

      // Merge consecutive turns of the same role to preserve strict user/model alternation
      const previous = normalized[normalized.length - 1];
      if (previous && previous.role === mappedRole) {
        const firstPart = previous.parts[0];
        if (firstPart && "text" in firstPart) {
          firstPart.text = `${firstPart.text}\n\n${text}`;
        } else {
          previous.parts.push({ text });
        }
      } else {
        normalized.push({ role: mappedRole, parts: [{ text }] });
      }
    }
  }

  const last = normalized[normalized.length - 1];
  if (last && last.role === "user") {
    const firstPart = last.parts[0];
    const isDuplicateText =
      firstPart && "text" in firstPart && firstPart.text.trim() === currentPrompt;
    if (isDuplicateText) {
      // Keep the existing prompt text and append any additional multimodal parts
      last.parts.push(...currentParts.slice(1));
    } else {
      last.parts.push(...currentParts);
    }
  } else {
    normalized.push({ role: "user", parts: currentParts });
  }

  return normalized;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scrubLogText(input: string): string {
  return input
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, "[redacted-key]")
    .replace(/key=[^&\s]+/gi, "key=[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

function extractGeminiErrorMessage(
  parsed: Record<string, unknown>,
  status: number,
): string {
  const errObj =
    parsed.error && typeof parsed.error === "object"
      ? (parsed.error as Record<string, unknown>)
      : null;
  if (typeof errObj?.message === "string" && errObj.message.trim()) {
    return errObj.message.trim();
  }
  return `Upstream model request failed with HTTP ${status}.`;
}

function isApiKeyError(
  status: number,
  message: string,
  parsed?: Record<string, unknown>,
): boolean {
  if (status === 401 || status === 403) return true;
  if (API_KEY_ERROR_PATTERN.test(message)) return true;
  const errObj =
    parsed?.error && typeof parsed.error === "object"
      ? (parsed.error as Record<string, unknown>)
      : null;
  const details = Array.isArray(errObj?.details) ? errObj.details : [];
  for (const detail of details) {
    if (
      detail &&
      typeof detail === "object" &&
      (detail as Record<string, unknown>).reason === "API_KEY_INVALID"
    ) {
      return true;
    }
  }
  return false;
}

function rankTextModel(modelId: string): number {
  const exactIdx = (PREFERRED_TEXT_MODELS as readonly string[]).indexOf(modelId);
  if (exactIdx !== -1) return exactIdx;
  if (/^gemini-3(?:\.\d+)?-flash/i.test(modelId)) return 10;
  if (/^gemini-3(?:\.\d+)?-pro/i.test(modelId)) return 15;
  if (/^gemini-2\.5-flash/i.test(modelId)) return 20;
  if (/^gemini-2\.5-pro/i.test(modelId)) return 25;
  if (/^gemini-2\.0-flash/i.test(modelId)) return 30;
  if (/^gemini-/i.test(modelId) && !/-exp/i.test(modelId)) return 40;
  return 50;
}

function rankImageModel(modelId: string): number {
  const exactIdx = (PREFERRED_IMAGE_MODELS as readonly string[]).indexOf(modelId);
  if (exactIdx !== -1) return exactIdx;
  if (/flash-image/i.test(modelId)) return 10;
  if (/image-generation/i.test(modelId)) return 20;
  return 30;
}

interface DiscoveryResult {
  ok: true;
  models: string[];
}

interface DiscoveryKeyError {
  ok: false;
  status: number;
  code: ErrorCode;
  message: string;
}

async function discoverActiveModels(
  apiKey: string,
  isImageMode: boolean,
): Promise<DiscoveryResult | DiscoveryKeyError> {
  const now = Date.now();
  if (modelCache && modelCache.expiresAt > now) {
    const cached = isImageMode ? modelCache.imageModels : modelCache.textModels;
    if (cached.length > 0) {
      return { ok: true, models: cached.slice(0, MAX_ACTIVE_MODELS) };
    }
  }

  try {
    const res = await fetch(`${GEMINI_API_BASE}?pageSize=100`, {
      method: "GET",
      headers: {
        "x-goog-api-key": apiKey,
      },
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const msg = extractGeminiErrorMessage(parsed, res.status);
      console.error(
        `[mineiq-analyse] model-discovery status=${res.status} reason=${scrubLogText(msg)}`,
      );
      if (isApiKeyError(res.status, msg, parsed)) {
        return {
          ok: false,
          status: 401,
          code: "API_KEY_INVALID",
          message:
            "The server Gemini API key is invalid or unauthorized. Update GEMINI_API_KEY in Supabase Edge Function secrets.",
        };
      }
      // Fall back safely to ordered default candidates if discovery endpoint itself had a transient blip
      return {
        ok: true,
        models: [...(isImageMode ? PREFERRED_IMAGE_MODELS : FALLBACK_TEXT_MODELS)].slice(
          0,
          MAX_ACTIVE_MODELS,
        ),
      };
    }

    const rawModels = Array.isArray(parsed.models) ? parsed.models : [];
    const textSet = new Set<string>();
    const imageSet = new Set<string>();

    for (const entry of rawModels) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const rawName = typeof item.name === "string" ? item.name.trim() : "";
      const methods = Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      if (!rawName || !methods.includes("generateContent")) continue;

      const modelId = rawName.replace(/^models\//i, "");
      if (!/^gemini-/i.test(modelId)) continue;

      if (/image/i.test(modelId) && !/imagen/i.test(modelId)) {
        imageSet.add(modelId);
        continue;
      }

      if (!EXCLUDED_TEXT_MODEL_PATTERN.test(modelId)) {
        textSet.add(modelId);
      }
    }

    const textModels = [...textSet]
      .sort((a, b) => rankTextModel(a) - rankTextModel(b) || b.localeCompare(a))
      .slice(0, MAX_ACTIVE_MODELS);
    const imageModels = [...imageSet]
      .sort((a, b) => rankImageModel(a) - rankImageModel(b) || b.localeCompare(a))
      .slice(0, MAX_ACTIVE_MODELS);

    const finalText =
      textModels.length > 0
        ? textModels
        : [...FALLBACK_TEXT_MODELS].slice(0, MAX_ACTIVE_MODELS);
    const finalImage =
      imageModels.length > 0
        ? imageModels
        : [...PREFERRED_IMAGE_MODELS].slice(0, MAX_ACTIVE_MODELS);

    modelCache = {
      expiresAt: now + MODEL_CACHE_TTL_MS,
      textModels: finalText,
      imageModels: finalImage,
    };

    return {
      ok: true,
      models: isImageMode ? finalImage : finalText,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Discovery timeout";
    console.error(
      `[mineiq-analyse] model-discovery error=${scrubLogText(errMsg)}`,
    );
    return {
      ok: true,
      models: [...(isImageMode ? PREFERRED_IMAGE_MODELS : FALLBACK_TEXT_MODELS)].slice(
        0,
        MAX_ACTIVE_MODELS,
      ),
    };
  }
}

interface GeminiAttemptResult {
  ok: true;
  model: string;
  data: Record<string, unknown>;
}

interface GeminiFailoverFailure {
  ok: false;
  status: number;
  code: ErrorCode;
  message: string;
}

async function generateWithFailover(params: {
  models: readonly string[];
  apiKey: string;
  requestBody: Record<string, unknown>;
  attemptTimeoutMs: number;
  totalBudgetMs: number;
}): Promise<GeminiAttemptResult | GeminiFailoverFailure> {
  const startedAt = Date.now();
  let sawOverloaded = false;
  let sawQuotaExceeded = false;
  let lastStatus = 502;
  let lastMessage =
    "Could not complete the intelligence request across available models. Please try again.";

  const activeModels = params.models.slice(0, MAX_ACTIVE_MODELS);

  for (let modelIdx = 0; modelIdx < activeModels.length; modelIdx++) {
    const model = activeModels[modelIdx];
    const endpoint = `${GEMINI_API_BASE}/${model}:generateContent`;

    for (let attemptIdx = 0; attemptIdx <= 1; attemptIdx++) {
      if (Date.now() - startedAt >= params.totalBudgetMs) {
        break;
      }

      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": params.apiKey,
          },
          body: JSON.stringify(params.requestBody),
          signal: AbortSignal.timeout(params.attemptTimeoutMs),
        });

        const rawText = await res.text();
        let parsed: Record<string, unknown> = {};
        try {
          parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          parsed = {};
        }

        if (res.ok) {
          return { ok: true, model, data: parsed };
        }

        const upstreamMessage = extractGeminiErrorMessage(parsed, res.status);
        console.error(
          `[mineiq-analyse] model=${model} attempt=${attemptIdx + 1} status=${res.status} reason=${scrubLogText(upstreamMessage)}`,
        );

        lastStatus = res.status;
        lastMessage = upstreamMessage;

        // 1. Invalid or unauthorized API key: stop immediately with clear error code
        if (isApiKeyError(res.status, upstreamMessage, parsed)) {
          return {
            ok: false,
            status: 401,
            code: "API_KEY_INVALID",
            message:
              "The server Gemini API key is invalid or unauthorized. Please update GEMINI_API_KEY in Supabase Edge Function secrets.",
          };
        }

        // 2. Skip 404 or 400 model-unsupported errors cleanly to the next available model
        if (
          res.status === 404 ||
          (res.status === 400 && MODEL_UNSUPPORTED_PATTERN.test(upstreamMessage))
        ) {
          break;
        }

        // 3. Hard daily/billing quota exhaustion on this model: skip immediately to next model
        if (res.status === 429 && HARD_QUOTA_PATTERN.test(upstreamMessage)) {
          sawQuotaExceeded = true;
          break;
        }

        // 4. Transient 429 rate-limit or 503/5xx high-demand errors: real backoff (700ms, then 1500ms)
        if (
          res.status === 429 ||
          res.status === 503 ||
          res.status === 500 ||
          res.status === 502 ||
          res.status === 504 ||
          OVERLOADED_PATTERN.test(upstreamMessage)
        ) {
          sawOverloaded = true;
          const remaining = params.totalBudgetMs - (Date.now() - startedAt);
          if (attemptIdx === 0 && remaining > RETRY_DELAYS_MS[0] + 1500) {
            await sleep(RETRY_DELAYS_MS[0]);
            continue;
          }
          if (
            modelIdx < activeModels.length - 1 &&
            remaining > RETRY_DELAYS_MS[1] + 1500
          ) {
            await sleep(RETRY_DELAYS_MS[1]);
          }
          break;
        }

        // 5. Other non-retryable 400 bad-request payload errors
        return {
          ok: false,
          status: res.status,
          code: "UPSTREAM_ERROR",
          message:
            "The intelligence request could not be processed. Please refine your prompt or attached files and try again.",
        };
      } catch (err) {
        sawOverloaded = true;
        const errMsg =
          err instanceof Error ? err.message : "Upstream network or timeout error.";
        console.error(
          `[mineiq-analyse] model=${model} attempt=${attemptIdx + 1} status=timeout_or_network reason=${scrubLogText(errMsg)}`,
        );
        const remaining = params.totalBudgetMs - (Date.now() - startedAt);
        if (attemptIdx === 0 && remaining > RETRY_DELAYS_MS[0] + 1500) {
          await sleep(RETRY_DELAYS_MS[0]);
          continue;
        }
        break;
      }
    }
  }

  if (sawOverloaded) {
    return {
      ok: false,
      status: 503,
      code: "OVERLOADED",
      message:
        "The intelligence engine is temporarily experiencing high demand across available models. Please try again in a few seconds.",
    };
  }

  if (sawQuotaExceeded) {
    return {
      ok: false,
      status: 429,
      code: "QUOTA_EXCEEDED",
      message:
        "The server Gemini API daily quota or billing limit has been reached. Check your Gemini API quota and billing settings.",
    };
  }

  return {
    ok: false,
    status: lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502,
    code: "UPSTREAM_ERROR",
    message:
      scrubLogText(lastMessage) ||
      "Could not complete the intelligence request across available models. Please try again.",
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          code: "API_KEY_INVALID",
          error:
            "GEMINI_API_KEY is not configured in Supabase Edge Function secrets.",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json();
    const prompt = String(body?.prompt || "").trim();
    const hasAttachments = Array.isArray(body?.attachments) && body.attachments.length > 0;
    const effectivePrompt =
      prompt ||
      (hasAttachments
        ? "Analyse the attached file(s) and summarise key mining and engineering findings."
        : "");

    if (!effectivePrompt) {
      return new Response(
        JSON.stringify({ error: "Prompt is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const isImageMode = body?.mode === "image";
    const systemInstruction = buildSystemPrompt({
      ...body,
      mode: isImageMode ? "image" : "text",
    });
    const currentParts = buildCurrentUserParts(effectivePrompt, body?.attachments);
    const contents = buildGeminiContents(body?.history, currentParts, effectivePrompt);

    const discovery = await discoverActiveModels(apiKey, isImageMode);
    if (!discovery.ok) {
      return new Response(
        JSON.stringify({ code: discovery.code, error: discovery.message }),
        {
          status: discovery.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const requestBody: Record<string, unknown> = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
    };

    if (isImageMode) {
      requestBody.generationConfig = {
        responseModalities: ["IMAGE", "TEXT"],
      };
    }

    const attempt = await generateWithFailover({
      models: discovery.models,
      apiKey,
      requestBody,
      attemptTimeoutMs: isImageMode
        ? IMAGE_ATTEMPT_TIMEOUT_MS
        : TEXT_ATTEMPT_TIMEOUT_MS,
      totalBudgetMs: isImageMode ? IMAGE_TOTAL_BUDGET_MS : TEXT_TOTAL_BUDGET_MS,
    });

    if (!attempt.ok) {
      return new Response(
        JSON.stringify({ code: attempt.code, error: attempt.message }),
        {
          status: attempt.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const data = attempt.data as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            inlineData?: { mimeType?: string; data?: string };
            inline_data?: { mime_type?: string; data?: string };
          }>;
        };
      }>;
    };

    const responseParts = Array.isArray(data?.candidates?.[0]?.content?.parts)
      ? data.candidates[0].content.parts
      : [];

    const textSegments: string[] = [];
    const images: GeneratedImage[] = [];

    for (const part of responseParts) {
      if (!part || typeof part !== "object") continue;
      if (typeof part.text === "string" && part.text.trim()) {
        textSegments.push(part.text);
      }
      const inline = part.inlineData || part.inline_data;
      if (inline && typeof inline.data === "string" && inline.data.trim()) {
        const mimeType =
          typeof inline.mimeType === "string"
            ? inline.mimeType
            : typeof inline.mime_type === "string"
              ? inline.mime_type
              : "image/png";
        images.push({ mimeType, data: inline.data });
      }
    }

    const combinedText = textSegments.join("\n\n").trim();
    const { cleanedText, followUps } = extractFollowUpsAndCleanText(combinedText);

    const reply =
      cleanedText ||
      (images.length > 0
        ? "Generated visual ready below. Review labels and engineering assumptions before operational use."
        : "No response text returned.");

    const payload: Record<string, unknown> = { reply };
    if (followUps.length > 0) {
      payload.followUps = followUps;
    }
    if (isImageMode || images.length > 0) {
      payload.images = images;
    }

    return new Response(JSON.stringify(payload), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Unexpected server error." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
