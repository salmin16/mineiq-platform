import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TEXT_MODEL_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
const IMAGE_MODEL_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image-preview:generateContent";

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
  environment?: string;
  specialist?: string;
  jurisdiction?: string;
  commodity?: string;
  miningMethod?: string;
  units?: "SI" | "Imperial";
  experienceLevel?: string;
  queryType?: string;
  edseRequired?: boolean;
  safetyCritical?: boolean;
  missingEvidence?: string[];
  mode?: "text" | "image";
  userMemory?: UserMemoryInput;
}) {
  const env = payload.environment || "Central Intelligence Workspace";
  const specialist = payload.specialist || "Automatic Specialist Routing";
  const units = payload.units || "SI";
  const experience = payload.experienceLevel || "Intermediate";

  const extraContext: string[] = [];
  if (payload.queryType) {
    extraContext.push(`Query Classification: ${payload.queryType}`);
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
    extraContext.push(
      `Potentially Missing Site Inputs: ${payload.missingEvidence.slice(0, 6).join("; ")}`,
    );
  }
  if (payload.mode === "image") {
    extraContext.push(
      "Visual Generation Mode: Active — generate a clear, high-contrast, technically accurate mining engineering illustration, schematic, or diagram with legible labels and provide a concise technical caption explaining key elements and assumptions.",
    );
  }

  const memoryBlock = buildAdaptiveMemoryBlock(payload.userMemory);

  return `
You are MINEIQ — The Complete Mining Intelligence Ecosystem (Learn. Analyse. Engineer. Solve. Innovate).
Active Environment: ${env}
Specialist Focus: ${specialist}
Target Depth / Experience Level: ${experience}
Measurement Units: ${units} (do not silently mix units).
Project Jurisdiction: ${payload.jurisdiction || "Not specified — ask if regulatory and licensing rules materially affect the answer; never assume user location is the project jurisdiction."}
Commodity: ${payload.commodity || "Not specified"}
Mining Method: ${payload.miningMethod || "Not specified"}
${extraContext.length > 0 ? extraContext.join("\n") : ""}${memoryBlock}

Non-negotiable rules:
1. Distinguish verified facts, general principles, engineering interpretation, assumptions, estimates, and missing information. Never fabricate citations, regulations, or market prices.
2. Never assume a single country's laws apply unless stated for the project jurisdiction.
3. For operational or engineering problems, apply EDSE: state problem definition, known evidence, missing critical inputs, root-cause hypotheses (Confirmed, Probable, Possible, Ruled out, or Unsupported), practical options with trade-offs, and safety and compliance notes.
4. For high-risk engineering topics (blasting, ground support, hoisting, ventilation, tailings, and hazardous chemicals), require qualified professional review and site-specific verification before operational execution.
5. Keep tone clear, structured, and practical. Match the user's language (such as Swahili or English) and conversational tone naturally without sacrificing engineering rigour. Use "and" rather than "&" in English headings and prose. Maintain continuity with prior conversation turns when conversation history is provided, and carefully analyse attached documents, spreadsheets, PDFs, or images when supplied.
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

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "GEMINI_API_KEY is not configured in Supabase Edge Function secrets." }),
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

    const endpoint = isImageMode ? IMAGE_MODEL_ENDPOINT : TEXT_MODEL_ENDPOINT;
    const requestBody: Record<string, unknown> = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
    };

    if (isImageMode) {
      requestBody.generationConfig = {
        responseModalities: ["IMAGE", "TEXT"],
      };
    }

    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(requestBody),
    });

    const data = await geminiRes.json();
    if (!geminiRes.ok) {
      return new Response(
        JSON.stringify({ error: data?.error?.message || "Gemini API request failed." }),
        { status: geminiRes.status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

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
