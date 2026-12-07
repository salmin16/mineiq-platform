import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

const TEXT_MODEL_CHAIN = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.1-flash-lite-preview",
  "gemini-3-flash-preview",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
  "gemini-2.5-pro",
] as const;

const BACKOFF_DELAYS_MS = [500, 1200] as const;
const TEXT_ATTEMPT_TIMEOUT_MS = 15_000;
const DISCOVERY_TIMEOUT_MS = 5_000;
const TOTAL_FAILOVER_BUDGET_MS = 32_000;
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
const TEXT_MAX_OUTPUT_TOKENS = 2048;
const TEXT_TEMPERATURE = 0.4;

const NEUTRAL_BUSY_MESSAGE =
  "MINEIQ Intelligence Synthesis is temporarily busy. Please try again in a moment.";

const EXCLUDED_FALLBACK_MODEL_PATTERN =
  /(embedding|embed|imagen|veo|tts|robotics|aqa|audio|live|image|nano-banana|computer-use|deep-research|^gemini-1\.|^gemini-2\.0)/i;

const API_KEY_ERROR_PATTERN =
  /api[_ ]?key[_ ]?(invalid|not valid|expired|missing)|invalid api key|permission denied|unauthenticated/i;
const HARD_QUOTA_PATTERN =
  /perday|daily|limit:\s*0|exceeded your current quota|free_tier_requests|billing|check your plan and billing/i;
const MODEL_UNSUPPORTED_PATTERN =
  /not found|not supported for generatecontent|is not supported|deprecated|no longer available|unknown model/i;
const OVERLOADED_PATTERN =
  /high demand|overload|unavailable|temporarily|try again|rate limit|resource_exhausted|too many requests/i;

const IMAGE_REQUEST_PATTERN =
  /\b(?:generate|create|draw|sketch|illustrate|render|make|paint|produce|tengeneza|chora|unda)\b[^.!?\n]{0,70}\b(?:image|picture|photo|photograph|diagram|schematic|illustration|cross[- ]?section|drawing|visual|poster|infographic|artwork|picha|mchoro)\b/i;

const CHART_REQUEST_PATTERN =
  /\b(?:chart|graph|plot|curve|histogram|bar\s+chart|line\s+chart|area\s+chart|trend\s+line|grafu|chati)\b/i;

const SWAHILI_DETECT_PATTERN =
  /\b(?:habari|tafadhali|naomba|nieleze|eleza|chora|tengeneza|picha|mchoro|mgodi|madini|uchimbaji|mwamba|dhahabu|mlipuko|hewa|usalama|kwa\s+kiswahili)\b/i;

type ErrorCode =
  | "ENGINE_BUSY"
  | "ENGINE_QUOTA"
  | "ENGINE_CONFIG";

let discoveredFallbackCache: {
  expiresAt: number;
  models: string[];
} | null = null;

let lastHealthyModelCache: {
  expiresAt: number;
  model: string;
} | null = null;

const unsupportedModelCache = new Map<string, number>();

function isModelCachedUnsupported(model: string, now: number): boolean {
  const expiresAt = unsupportedModelCache.get(model);
  if (expiresAt === undefined) return false;
  if (expiresAt <= now) {
    unsupportedModelCache.delete(model);
    return false;
  }
  return true;
}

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

const MAX_HISTORY_TURNS = 8;
const MAX_TURN_CHARS = 4000;
const MAX_ATTACHMENTS = 5;
const MAX_EXTRACTED_CHARS = 24000;
const MAX_MEMORY_ITEMS = 3;
const MAX_MEMORY_ITEM_CHARS = 120;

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
  mode?: "text" | "image-guidance";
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
  if (payload.mode === "image-guidance") {
    extraContext.push(
      "Image-Request Guidance Mode: The user asked to generate, draw, or create an image. Do NOT attempt image generation and do NOT mention internal models, APIs, quotas, or billing. Politely clarify (in the user's language, English or Swahili) that MINEIQ specializes in mining intelligence, engineering calculations and technical analysis rather than direct image generation, welcome the user to upload any existing mine plan, geological map, or site photo for inspection, and immediately provide a well-structured, copy-ready section titled '### Visual Design Prompt' tailored to their exact request.",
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
6. For mathematical and engineering calculations (such as drill and blast design, linear charge concentration, explosive mass per hole, rock volume and tonnage, powder factor, ventilation airflow, pumping head, and pit stability), enforce strict arithmetic accuracy and KaTeX-compatible formatting:
   - Verify every unit conversion, intermediate product/quotient, and final numerical result step by step before writing the answer, checking both arithmetic accuracy and physical order of magnitude in exact SI units.
   - Place every section and parameter heading on its own dedicated line with a blank line before and after it, showing the variable symbol in inline math (for example, "### Linear Charge Concentration ($q_l$)"). Never glue headings directly after prose or closing "$$" delimiters.
   - Present each governing formula, explicit intermediate substitution with SI units, and final calculated value inside its own standalone display math block ("$$" on its own opening and closing lines with blank lines before and after), using clean standard LaTeX (\frac{a}{b}, \times, \pi, \rho, \text{kg/m}^3). Never place two "$$...$$" blocks on the same line or cram raw \mathbf{...\text{...}} formulas inside dense bullet lines.
7. Structured Charts and Visual Trends (STRICTLY NO ASCII ART PLOTS):
   - NEVER draw ASCII or text-art graphs, charts, or curves built from "/", "\\\\", "|", "_", "*", or dashes.
   - Whenever a prompt asks for a chart, graph, plot, curve, comparison over time, or quantitative visual trend (such as energy dynamics, blasting versus fragmentation, bench stability profiles, grade-tonnage curves, or cost and tonnage comparisons), output a fenced chart block that starts on its own new line (preceded by a blank line) with \`\`\`mineiq-chart, contains a single valid JSON object on the following line(s), and closes with \`\`\` on its own line (followed by a blank line). Never label a chart block as \`\`\`json.
   - Use this exact JSON schema:

\`\`\`mineiq-chart
{"type":"line","title":"Fragmentation P80 and Powder Factor","xLabel":"Powder factor (kg/m3)","yLabel":"P80 (mm)","unit":"mm","labels":["0.45","0.55","0.65","0.75"],"series":[{"name":"Granite bench","values":[290,235,185,155]}]}
\`\`\`

   - Allowed "type" values are strictly "line", "area", or "bar". Every value in "values" must be a plain finite JSON number matching the length of "labels" (2 to 12 points, 1 to 4 series). Use "and" rather than "&" in chart titles and labels.
8. At the very end of your response, append exactly one machine-readable tag containing a valid JSON array of 3 concise, high-value follow-up questions tailored specifically to this discussion and written in the user's active language (each under 120 characters, no markdown code fences, nothing after the closing tag):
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

function isSwahiliRequest(prompt: string, rawMemory: unknown): boolean {
  if (rawMemory && typeof rawMemory === "object") {
    const mem = rawMemory as UserMemoryInput;
    if (typeof mem.languageCode === "string" && mem.languageCode.toLowerCase() === "sw") {
      return true;
    }
  }
  return SWAHILI_DETECT_PATTERN.test(prompt);
}

function isImageGenerationRequest(
  prompt: string,
  mode: unknown,
  hasAttachments: boolean,
): boolean {
  if (mode === "image") return true;
  // Data charts, graphs, plots and curves are rendered via mineiq-chart visual cards
  if (CHART_REQUEST_PATTERN.test(prompt)) return false;
  if (!IMAGE_REQUEST_PATTERN.test(prompt)) return false;
  // If user uploaded an image and asked to inspect/analyse it, let normal multimodal inspection run
  if (
    hasAttachments &&
    /\b(?:inspect|analyse|analyze|review|check|describe|explain|read|kagua|chambua|eleza)\b/i.test(
      prompt,
    )
  ) {
    return false;
  }
  return true;
}

function buildFallbackImageGuidanceReply(
  prompt: string,
  swahili: boolean,
): { reply: string; followUps: string[] } {
  const cleanSubject = prompt.replace(/\s+/g, " ").trim().slice(0, 220);

  if (swahili) {
    return {
      reply: [
        "MINEIQ imejikita katika uchambuzi wa kihandisi wa madini, mahesabu ya kiufundi na ushauri wa kiutendaji badala ya kutengeneza picha moja kwa moja. Hata hivyo, unaweza kupakia ramani ya mgodi, mchoro wa kijiolojia au picha ya eneo la kazi ili MINEIQ ikuchambulie kitaalamu.",
        "",
        "### Visual Design Prompt",
        "",
        `> Technical mining engineering illustration depicting: ${cleanSubject}. Clean architectural and geological cross-section style, high-contrast crisp linework, accurate SI scale bars and clear callout labels, balanced matte graphite, slate and warm mineral tones, publication-grade engineering layout, no watermark.`,
        "",
        "Unaweza kunakili maelekezo haya moja kwa moja na kuyatumia kwenye zana yako ya kutengeneza picha, kisha ukarudi hapa MINEIQ kwa vipimo vya kihandisi au ukaguzi wa picha utakayopata.",
      ].join("\n"),
      followUps: [
        "Tengeneza jedwali la vigezo vya kihandisi vinavyohusiana na mchoro huu",
        "Orodhesha lebo muhimu za kiufundi na vipimo vya SI vya kuweka kwenye mchoro",
        "Eleza hatua za ukaguzi wa usalama na usanifu kabla ya utekelezaji",
      ],
    };
  }

  return {
    reply: [
      "MINEIQ specializes in mining intelligence, engineering calculations and technical analysis rather than direct image generation. You are welcome to upload any existing mine plan, geological map, cross-section or site photo anytime for structured engineering inspection.",
      "",
      "### Visual Design Prompt",
      "",
      `> Publication-grade mining engineering technical visual depicting: ${cleanSubject}. Clean orthographic and cross-sectional drafting style, crisp legible callout labels with SI units, balanced high-contrast layout, realistic geological strata and operational scale cues, executive technical report aesthetic, no watermark.`,
      "",
      "You can copy this Visual Design Prompt directly into your preferred visual creation tool, or ask MINEIQ to prepare the underlying engineering specifications, dimensions and design table.",
    ].join("\n"),
    followUps: [
      "Build a structured table of engineering parameters and SI dimensions for this design",
      "List the essential technical callout labels to include on this schematic",
      "Outline safety and geotechnical checks related to this layout",
    ],
  };
}

async function discoverAdditionalActiveModels(
  apiKey: string,
  alreadyTried: Set<string>,
): Promise<string[]> {
  const now = Date.now();
  if (discoveredFallbackCache && discoveredFallbackCache.expiresAt > now) {
    return discoveredFallbackCache.models.filter((m) => !alreadyTried.has(m));
  }

  try {
    const res = await fetch(`${GEMINI_API_BASE}?pageSize=100`, {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const parsed = (await res.json()) as { models?: unknown };
    const rawModels = Array.isArray(parsed.models) ? parsed.models : [];
    const found: string[] = [];

    for (const entry of rawModels) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const rawName = typeof item.name === "string" ? item.name.trim() : "";
      const methods = Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      if (!rawName || !methods.includes("generateContent")) continue;
      const modelId = rawName.replace(/^models\//i, "");
      if (
        !/^gemini-/i.test(modelId) ||
        EXCLUDED_FALLBACK_MODEL_PATTERN.test(modelId)
      ) {
        continue;
      }
      found.push(modelId);
    }

    // Prefer flash/latest models first for fast recovery
    found.sort((a, b) => {
      const score = (id: string) =>
        /flash-lite/i.test(id)
          ? 0
          : /flash/i.test(id)
            ? 1
            : /pro/i.test(id)
              ? 2
              : 3;
      return score(a) - score(b) || b.localeCompare(a);
    });

    discoveredFallbackCache = {
      expiresAt: now + MODEL_CACHE_TTL_MS,
      models: found.slice(0, 10),
    };
    return discoveredFallbackCache.models.filter(
      (m) => !alreadyTried.has(m) && !isModelCachedUnsupported(m, now),
    );
  } catch {
    return [];
  }
}

function buildModelRequestBody(
  baseBody: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = {
    temperature: TEXT_TEMPERATURE,
    maxOutputTokens: TEXT_MAX_OUTPUT_TOKENS,
  };

  // Apply thinkingConfig strictly only on models that support low-latency non-thinking mode
  if (model === "gemini-2.5-flash") {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  } else if (/^gemini-3(?:\.\d+)?-flash/i.test(model)) {
    generationConfig.thinkingConfig = { thinkingLevel: "MINIMAL" };
  }

  return {
    ...baseBody,
    generationConfig,
  };
}

async function generateWithFailover(params: {
  models: readonly string[];
  apiKey: string;
  baseRequestBody: Record<string, unknown>;
  attemptTimeoutMs: number;
}): Promise<GeminiAttemptResult | GeminiFailoverFailure> {
  const startedAt = Date.now();
  let sawOverloaded = false;
  let sawQuotaExceeded = false;
  let backoffStep = 0;

  const initialQueue: string[] = [];
  if (
    lastHealthyModelCache &&
    lastHealthyModelCache.expiresAt > startedAt &&
    !isModelCachedUnsupported(lastHealthyModelCache.model, startedAt)
  ) {
    initialQueue.push(lastHealthyModelCache.model);
  }
  for (const model of params.models) {
    if (
      !initialQueue.includes(model) &&
      !isModelCachedUnsupported(model, startedAt)
    ) {
      initialQueue.push(model);
    }
  }
  // Always keep at least the first configured model if cache cleared everything
  if (initialQueue.length === 0 && params.models.length > 0) {
    initialQueue.push(params.models[0]);
  }

  const queue: string[] = [...initialQueue];
  const triedFirstPass = new Set<string>();
  const retriedSecondPass = new Set<string>();
  const transientCandidates: string[] = [];
  let expandedWithDiscovery = false;
  let startedSecondPass = false;

  while (queue.length > 0) {
    const elapsed = Date.now() - startedAt;
    if (elapsed >= TOTAL_FAILOVER_BUDGET_MS) {
      break;
    }

    const model = queue.shift()!;
    if (!startedSecondPass) {
      if (triedFirstPass.has(model)) continue;
      triedFirstPass.add(model);
    } else {
      if (retriedSecondPass.has(model)) continue;
      retriedSecondPass.add(model);
    }

    const endpoint = `${GEMINI_API_BASE}/${model}:generateContent`;
    let bodyToSend = buildModelRequestBody(params.baseRequestBody, model);

    for (let attempt = 0; attempt <= 1; attempt++) {
      const remainingBeforeCall = TOTAL_FAILOVER_BUDGET_MS - (Date.now() - startedAt);
      if (remainingBeforeCall < 2500) {
        break;
      }

      const callTimeoutMs = Math.min(
        params.attemptTimeoutMs,
        Math.max(4000, remainingBeforeCall - 500),
      );

      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": params.apiKey,
          },
          body: JSON.stringify(bodyToSend),
          signal: AbortSignal.timeout(callTimeoutMs),
        });

        const rawText = await res.text();
        let parsed: Record<string, unknown> = {};
        try {
          parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          parsed = {};
        }

        if (res.ok) {
          lastHealthyModelCache = {
            expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
            model,
          };
          return { ok: true, model, data: parsed };
        }

        const upstreamMessage = extractGeminiErrorMessage(parsed, res.status);
        console.error(
          `[mineiq-analyse] model=${model} attempt=${attempt + 1} status=${res.status} reason=${scrubLogText(upstreamMessage)}`,
        );

        // 1. Invalid or unauthorized upstream key: log server-side, return brand-pure ENGINE_CONFIG
        if (isApiKeyError(res.status, upstreamMessage, parsed)) {
          return {
            ok: false,
            status: 503,
            code: "ENGINE_CONFIG",
            message: NEUTRAL_BUSY_MESSAGE,
          };
        }

        // 2. If a model rejects thinkingConfig with 400 INVALID_ARGUMENT, strip it and retry once immediately
        if (
          res.status === 400 &&
          attempt === 0 &&
          !MODEL_UNSUPPORTED_PATTERN.test(upstreamMessage) &&
          bodyToSend.generationConfig &&
          typeof bodyToSend.generationConfig === "object" &&
          "thinkingConfig" in (bodyToSend.generationConfig as Record<string, unknown>)
        ) {
          const { thinkingConfig: _removed, ...restGenConfig } =
            bodyToSend.generationConfig as Record<string, unknown>;
          void _removed;
          bodyToSend = {
            ...bodyToSend,
            generationConfig: restGenConfig,
          };
          continue;
        }

        // 3. Skip 404 or 400 model-unsupported errors immediately and cache as unsupported
        if (
          res.status === 404 ||
          (res.status === 400 && MODEL_UNSUPPORTED_PATTERN.test(upstreamMessage))
        ) {
          unsupportedModelCache.set(model, Date.now() + MODEL_CACHE_TTL_MS);
          if (lastHealthyModelCache?.model === model) {
            lastHealthyModelCache = null;
          }
          break;
        }

        // 4. Hard daily/billing quota exhaustion on this model: move immediately to next model
        if (res.status === 429 && HARD_QUOTA_PATTERN.test(upstreamMessage)) {
          sawQuotaExceeded = true;
          break;
        }

        // 5. Transient 429 rate-limit or 503/5xx high-demand: exponential backoff (500ms, 1200ms)
        if (
          res.status === 429 ||
          res.status === 503 ||
          res.status === 500 ||
          res.status === 502 ||
          res.status === 504 ||
          OVERLOADED_PATTERN.test(upstreamMessage)
        ) {
          sawOverloaded = true;
          if (!transientCandidates.includes(model)) {
            transientCandidates.push(model);
          }
          const delayMs =
            BACKOFF_DELAYS_MS[Math.min(backoffStep, BACKOFF_DELAYS_MS.length - 1)];
          backoffStep += 1;
          const remaining = TOTAL_FAILOVER_BUDGET_MS - (Date.now() - startedAt);
          if (remaining > delayMs + 2500) {
            await sleep(delayMs);
          }
          break;
        }

        // 6. Other non-retryable 400 bad-request payload errors
        return {
          ok: false,
          status: 400,
          code: "ENGINE_CONFIG",
          message:
            "This request could not be processed. Please refine your prompt or attached files and try again.",
        };
      } catch (err) {
        sawOverloaded = true;
        if (!transientCandidates.includes(model)) {
          transientCandidates.push(model);
        }
        const errMsg =
          err instanceof Error ? err.message : "Upstream network or timeout error.";
        console.error(
          `[mineiq-analyse] model=${model} attempt=${attempt + 1} status=timeout_or_network reason=${scrubLogText(errMsg)}`,
        );
        const delayMs =
          BACKOFF_DELAYS_MS[Math.min(backoffStep, BACKOFF_DELAYS_MS.length - 1)];
        backoffStep += 1;
        const remaining = TOTAL_FAILOVER_BUDGET_MS - (Date.now() - startedAt);
        if (remaining > delayMs + 2500) {
          await sleep(delayMs);
        }
        break;
      }
    }

    // If static chain is exhausted with budget remaining, lazily discover any other active models
    if (
      queue.length === 0 &&
      !expandedWithDiscovery &&
      Date.now() - startedAt < TOTAL_FAILOVER_BUDGET_MS - 6000
    ) {
      expandedWithDiscovery = true;
      const extras = await discoverAdditionalActiveModels(
        params.apiKey,
        triedFirstPass,
      );
      if (extras.length > 0) {
        queue.push(...extras.slice(0, 6));
      }
    }

    // If all distinct models experienced transient 503/429 and budget remains, retry top 2 once more
    if (
      queue.length === 0 &&
      !startedSecondPass &&
      transientCandidates.length > 0 &&
      Date.now() - startedAt < TOTAL_FAILOVER_BUDGET_MS - 8000
    ) {
      startedSecondPass = true;
      await sleep(1200);
      queue.push(...transientCandidates.slice(0, 2));
    }
  }

  if (sawOverloaded) {
    return {
      ok: false,
      status: 503,
      code: "ENGINE_BUSY",
      message: NEUTRAL_BUSY_MESSAGE,
    };
  }

  if (sawQuotaExceeded) {
    return {
      ok: false,
      status: 429,
      code: "ENGINE_QUOTA",
      message: NEUTRAL_BUSY_MESSAGE,
    };
  }

  return {
    ok: false,
    status: 503,
    code: "ENGINE_CONFIG",
    message: NEUTRAL_BUSY_MESSAGE,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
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
        JSON.stringify({ error: "Please enter a question or attach a file to analyse." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const isImageRequest = isImageGenerationRequest(
      effectivePrompt,
      body?.mode,
      hasAttachments,
    );
    const preferSwahili = isSwahiliRequest(effectivePrompt, body?.userMemory);

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      console.error("[mineiq-analyse] GEMINI_API_KEY secret is not configured.");
      if (isImageRequest) {
        return new Response(
          JSON.stringify(buildFallbackImageGuidanceReply(effectivePrompt, preferSwahili)),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          code: "ENGINE_CONFIG",
          error: NEUTRAL_BUSY_MESSAGE,
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const systemInstruction = buildSystemPrompt({
      ...body,
      mode: isImageRequest ? "image-guidance" : "text",
    });
    const currentParts = buildCurrentUserParts(effectivePrompt, body?.attachments);
    const contents = buildGeminiContents(body?.history, currentParts, effectivePrompt);

    const baseRequestBody: Record<string, unknown> = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
    };

    const attempt = await generateWithFailover({
      models: TEXT_MODEL_CHAIN,
      apiKey,
      baseRequestBody,
      attemptTimeoutMs: TEXT_ATTEMPT_TIMEOUT_MS,
    });

    if (!attempt.ok) {
      if (isImageRequest) {
        return new Response(
          JSON.stringify(buildFallbackImageGuidanceReply(effectivePrompt, preferSwahili)),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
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
          }>;
        };
      }>;
    };

    const responseParts = Array.isArray(data?.candidates?.[0]?.content?.parts)
      ? data.candidates[0].content.parts
      : [];

    const textSegments: string[] = [];

    for (const part of responseParts) {
      if (!part || typeof part !== "object") continue;
      if (typeof part.text === "string" && part.text.trim()) {
        textSegments.push(part.text);
      }
    }

    const combinedText = textSegments.join("\n\n").trim();
    const { cleanedText, followUps } = extractFollowUpsAndCleanText(combinedText);

    if (!cleanedText && isImageRequest) {
      return new Response(
        JSON.stringify(buildFallbackImageGuidanceReply(effectivePrompt, preferSwahili)),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const reply =
      cleanedText || "No response text was returned for this synthesis.";

    const payload: Record<string, unknown> = { reply };
    if (followUps.length > 0) {
      payload.followUps = followUps;
    }

    return new Response(JSON.stringify(payload), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error(
      `[mineiq-analyse] unhandled error=${scrubLogText(err instanceof Error ? err.message : String(err))}`,
    );
    return new Response(
      JSON.stringify({
        code: "ENGINE_BUSY",
        error: NEUTRAL_BUSY_MESSAGE,
      }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
