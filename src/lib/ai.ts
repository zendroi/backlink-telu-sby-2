import { inspectPage } from "@/lib/page-inspector";

export type GeneratedCommentPayload = {
  generatedComment: string;
  suggestedAnchorText: string;
  ethicalNote: string;
};

type GenerateCommentInput = {
  keyword: string;
  candidateUrl: string;
  candidateTitle: string;
  userWebsiteUrl: string;
  telkomTitle?: string;
  telkomUrl?: string;
  telkomSummary?: string;
};

function fallbackComment(input: GenerateCommentInput): GeneratedCommentPayload {
  const hasTelkomArticle = Boolean(input.telkomUrl);
  return {
    generatedComment: hasTelkomArticle
      ? `Pembahasan tentang ${input.keyword} di artikel ini cukup nyambung dengan kebutuhan pembaca yang sedang mencari referensi praktis. Bagian yang menekankan konteks penerapannya terasa penting, karena topik seperti ini sering terlalu teknis kalau tidak diberi contoh. Sebagai tambahan, referensi dari Telkom University Surabaya ini bisa jadi sudut pandang pelengkap: ${input.telkomUrl}`
      : `Pembahasan tentang ${input.keyword} di artikel ini cukup nyambung dengan kebutuhan pembaca yang sedang mencari referensi praktis. Bagian yang menekankan konteks penerapannya terasa penting, karena topik seperti ini sering terlalu teknis kalau tidak diberi contoh. Saya rasa poin seperti ini akan lebih kuat jika dilengkapi contoh penerapan nyata dan batasan penggunaannya.`,
    suggestedAnchorText: input.keyword,
    ethicalNote: hasTelkomArticle
      ? "Review komentar sebelum dipakai. Jangan kirim jika tidak relevan dengan isi artikel atau melanggar aturan website tujuan."
      : "Tidak ada artikel Telkom yang cukup relevan, jadi komentar dibuat tanpa backlink agar tidak memaksakan referensi."
  };
}

function buildPrompt(input: GenerateCommentInput, targetSummary: string) {
  const hasTelkomArticle = Boolean(input.telkomUrl);
  const telkomReferenceBlock = hasTelkomArticle
    ? `Artikel Telkom University Surabaya yang relevan:
- Judul: ${input.telkomTitle}
- URL artikel resmi: ${input.telkomUrl}
- Ringkasan: ${input.telkomSummary || "-"}`
    : `Artikel Telkom University Surabaya yang relevan:
- Belum ada artikel resmi Telkom Surabaya yang lolos relevansi untuk kandidat ini.
- Jangan menyebut Telkom University Surabaya.
- Jangan menulis domain homepage atau URL Telkom apa pun.`;

  return `
Buat komentar blog berbahasa Indonesia untuk backlink outreach yang etis.

Konteks target:
- Keyword/topik: ${input.keyword}
- Judul halaman target: ${input.candidateTitle}
- URL target: ${input.candidateUrl}
- Ringkasan halaman target: ${targetSummary || "-"}

${telkomReferenceBlock}

Aturan:
- Komentar natural, sopan, relevan, dan tidak terlihat spam.
- Jangan keyword stuffing.
- Jangan klaim palsu seperti "saya sudah memakai" jika tidak ada konteks.
- Jangan menyebut nama penulis/pembaca/orang tertentu kecuali jelas ada di konteks target.
- Jangan terlalu promosi.
- 80-120 kata.
- Dilarang membuat atau menebak URL Telkom.
- Jika ada URL artikel resmi Telkom, gunakan hanya URL itu dan jangan menggantinya dengan homepage.
- Jika belum ada artikel Telkom yang lolos relevansi, buat komentar tanpa menyebut Telkom dan tanpa backlink.
- Boleh menyisipkan satu referensi/link artikel Telkom secara halus hanya jika URL artikel resmi tersedia dan relevan.
- Jangan pakai format Markdown untuk link. Tulis URL polos saja.
- Hindari klaim personal seperti "saya telah membaca"; gunakan frasa netral seperti "ada referensi terkait".
- Output harus JSON valid dengan field:
  generatedComment, suggestedAnchorText, ethicalNote.
`.trim();
}

const TELKOM_URL_PATTERN =
  /https?:\/\/(?:www\.)?surabaya\.telkomuniversity\.ac\.id(?:\/[^\s"'<>)]*)?/gi;
const TELKOM_URL_TEST_PATTERN =
  /https?:\/\/(?:www\.)?surabaya\.telkomuniversity\.ac\.id(?:\/[^\s"'<>)]*)?/i;
const TELKOM_TEXT_PATTERN =
  /\b(telkom university surabaya|universitas telkom surabaya|telkom surabaya)\b/i;

function removeTelkomReferencesWithoutArticle(value: string) {
  const sentences = value
    .split(/(?<=[.!?])\s+/)
    .filter(
      (sentence) =>
        !TELKOM_URL_TEST_PATTERN.test(sentence) &&
        !TELKOM_TEXT_PATTERN.test(sentence) &&
        !/ditemukan di sini|diakses melalui/i.test(sentence)
    );

  return sentences
    .join(" ")
    .replace(TELKOM_URL_PATTERN, "")
    .replace(/\s+/g, " ")
    .trim();
}

function forceSelectedTelkomUrl(value: string, telkomUrl: string) {
  return value
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$2")
    .replace(TELKOM_URL_PATTERN, telkomUrl)
    .replace(/\[+(https?:\/\/[^\s\]]+)/g, "$1")
    .replace(/(https?:\/\/[^\s)]+)\)+/g, "$1")
    .replace(/Saya telah membaca/gi, "Ada referensi terkait dari")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeGeneratedComment(
  parsed: Partial<GeneratedCommentPayload>,
  input: GenerateCommentInput
): GeneratedCommentPayload {
  const fallback = fallbackComment(input);
  const hasTelkomArticle = Boolean(input.telkomUrl);
  const generatedComment = parsed.generatedComment || fallback.generatedComment;
  const suggestedAnchorText = parsed.suggestedAnchorText || input.keyword;
  const ethicalNote =
    parsed.ethicalNote ||
    "Pastikan komentar sesuai isi artikel dan aturan website tujuan.";

  if (!hasTelkomArticle) {
    const cleanedComment = removeTelkomReferencesWithoutArticle(generatedComment);
    return {
      generatedComment:
        cleanedComment.length >= 80 ? cleanedComment : fallback.generatedComment,
      suggestedAnchorText: TELKOM_TEXT_PATTERN.test(suggestedAnchorText)
        ? input.keyword
        : suggestedAnchorText,
      ethicalNote: fallback.ethicalNote
    };
  }

  return {
    generatedComment: forceSelectedTelkomUrl(generatedComment, input.telkomUrl as string),
    suggestedAnchorText,
    ethicalNote
  };
}

async function callOpenAI(prompt: string, input: GenerateCommentInput) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            "Anda adalah asisten SEO etis. Anda membuat draft komentar yang relevan, manusiawi, dan tidak spam."
        },
        { role: "user", content: prompt }
      ],
      temperature: 0.55,
      response_format: { type: "json_object" }
    })
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`OpenAI gagal: ${response.status}${body ? ` - ${body.slice(0, 180)}` : ""}`);
  }

  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content;
  const parsed = JSON.parse(content) as GeneratedCommentPayload;
  return normalizeGeneratedComment(parsed, input);
}

async function callGroq(prompt: string, input: GenerateCommentInput) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GROQ_MODEL || "llama-3.1-8b-instant";
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            "Anda adalah asisten SEO etis. Balas hanya dengan JSON valid tanpa markdown."
        },
        { role: "user", content: prompt }
      ],
      temperature: 0.55
    })
  });

  if (!response.ok) {
    throw new Error(`Groq gagal: ${response.status}`);
  }

  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content || "{}";
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch?.[0] || content) as GeneratedCommentPayload;
  return normalizeGeneratedComment(parsed, input);
}

export async function generateSeoComment(input: GenerateCommentInput) {
  const inspected = await inspectPage(input.candidateUrl).catch(() => null);
  const prompt = buildPrompt(input, inspected?.summary || "");
  const primaryProvider = (process.env.AI_PRIMARY_PROVIDER || "openai").toLowerCase();
  const providers =
    primaryProvider === "groq"
      ? [callGroq, callOpenAI]
      : [callOpenAI, callGroq];

  for (const provider of providers) {
    try {
      const result = await provider(prompt, input);
      if (result) return result;
    } catch (error) {
      console.warn(error instanceof Error ? error.message : error);
    }
  }

  return fallbackComment(input);
}
