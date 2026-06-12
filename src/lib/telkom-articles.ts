import { inspectPage } from "@/lib/page-inspector";
import { prisma } from "@/lib/prisma";
import { SearchResult, searchTelkomArticles } from "@/lib/search";

type EnsureTelkomArticleInput = {
  projectId: number;
  keyword: string;
  context: string;
};

type TelkomArticleForScoring = {
  id: number;
  title: string;
  url: string;
  summary: string;
  relevanceReason: string;
  _count?: {
    comments: number;
  };
};

export type RankedTelkomArticle = TelkomArticleForScoring & {
  relevanceScore: number;
  matchedTerms: string[];
  meetsThreshold: boolean;
  isSeedArticle: boolean;
};

const SCORE_STOPWORDS = new Set([
  "https",
  "http",
  "www",
  "yang",
  "dan",
  "atau",
  "untuk",
  "dengan",
  "artikel",
  "comment",
  "website",
  "telkom",
  "university",
  "surabaya",
  "universitas",
  "data",
  "model",
  "analysis",
  "analisis",
  "method",
  "metode",
  "student",
  "mahasiswa",
  "google",
  "scholar",
  "services",
  "reference",
  "referensi",
  "digital",
  "artikel",
  "penting"
]);

const MIN_RELEVANCE_SCORE = Number(process.env.TELKOM_RELEVANCE_MIN_SCORE || 8);
const MIN_BEST_EFFORT_SCORE = Number(process.env.TELKOM_BEST_EFFORT_MIN_SCORE || 5);
const TELKOM_LIVE_SEARCH_RESULTS = Number(process.env.TELKOM_LIVE_SEARCH_RESULTS || 30);
const TELKOM_SEED_MIN_LIVE_RESULTS = Number(process.env.TELKOM_SEED_MIN_LIVE_RESULTS || 5);
const TELKOM_ARTICLE_INSPECT_LIMIT = Number(process.env.TELKOM_ARTICLE_INSPECT_LIMIT || 4);

const TOPIC_ALIASES = [
  {
    patterns: ["tensorflow", "keras", "deep", "neural"],
    terms: [
      "tensorflow",
      "machine",
      "learning",
      "deep",
      "neural",
      "artificial",
      "intelligence",
      "sains",
      "science",
      "python"
    ]
  },
  {
    patterns: ["artificial", "intelligence", "kecerdasan", "machine", "learning"],
    terms: [
      "artificial",
      "intelligence",
      "kecerdasan",
      "buatan",
      "machine",
      "learning",
      "teknologi",
      "otomasi"
    ]
  },
  {
    patterns: ["regression", "regresi", "predictive", "prediksi"],
    terms: [
      "regression",
      "regresi",
      "prediksi",
      "predictive",
      "analytics",
      "statistika",
      "machine",
      "learning",
      "sains",
      "science"
    ]
  },
  {
    patterns: ["naive", "bayes", "classification", "klasifikasi"],
    terms: [
      "naive",
      "bayes",
      "classification",
      "klasifikasi",
      "machine",
      "learning",
      "mining",
      "algoritma"
    ]
  },
  {
    patterns: ["programming", "pemrograman", "python", "developer"],
    terms: [
      "programming",
      "pemrograman",
      "python",
      "software",
      "engineering",
      "informatika",
      "developer",
      "artificial",
      "intelligence"
    ]
  }
];

const OFFICIAL_TELKOM_SEED_ARTICLES = [
  {
    patterns: ["tensorflow", "keras", "deep", "neural", "machine", "learning"],
    title: "7 Keahlian Penting yang Perlu Dimiliki Mahasiswa Sains Data untuk Sukses di Era Digital",
    url: "https://surabaya.telkomuniversity.ac.id/7-keahlian-penting-yang-perlu-dimiliki-mahasiswa-sains-data-untuk-sukses-di-era-digital/",
    snippet:
      "Artikel resmi Telkom University Surabaya tentang keahlian sains data, termasuk pemahaman machine learning dan tools pendukung."
  },
  {
    patterns: ["tensorflow", "artificial", "intelligence", "machine", "learning", "programming"],
    title: "Artificial Intelligence: Pengertian, Cara Kerja, dan Aplikasinya",
    url: "https://surabaya.telkomuniversity.ac.id/artificial-intelligence-pengertian-cara-kerja-dan-aplikasinya/",
    snippet:
      "Artikel resmi Telkom University Surabaya tentang konsep artificial intelligence, cara kerja, dan aplikasinya."
  },
  {
    patterns: ["tensorflow", "artificial", "intelligence", "machine", "learning", "chatgpt"],
    title: "Tidak hanya ChatGPT, Berikut Berbagai Jenis AI dan Penerapannya di Berbagai Bidang",
    url: "https://surabaya.telkomuniversity.ac.id/tidak-hanya-chatgpt-berikut-berbagai-jenis-ai-dan-penerapannya-di-berbagai-bidang/",
    snippet:
      "Artikel resmi Telkom University Surabaya tentang jenis-jenis AI dan penerapannya di berbagai bidang."
  },
  {
    patterns: ["data", "science", "regression", "regresi", "analytics", "machine", "learning"],
    title: "Ketahui 3 Pilar Penting Pendukung Data Science",
    url: "https://surabaya.telkomuniversity.ac.id/ketahui-3-pilar-penting-pendukung-data-science/",
    snippet:
      "Artikel resmi Telkom University Surabaya tentang fondasi data science yang relevan untuk analisis data dan machine learning."
  },
  {
    patterns: ["data", "science", "analytics", "regression", "regresi", "big"],
    title: "Big Data Analytics: Mengerti, Fungsi, Jenis, dan Mengaplikasiannya",
    url: "https://surabaya.telkomuniversity.ac.id/big-data-analytics-mengerti-fungsi-jenis-dan-mengaplikasiannya/",
    snippet:
      "Artikel resmi Telkom University Surabaya tentang big data analytics, fungsi, jenis, dan penerapannya."
  },
  {
    patterns: ["software", "engineering", "programming", "developer", "informatika"],
    title: "5 Alasan Mengapa Software Engineering Adalah Jurusan Yang Menjanjikan di Masa Depan",
    url: "https://surabaya.telkomuniversity.ac.id/5-alasan-mengapa-software-engineering-adalah-jurusan-yang-menjanjikan-di-masa-depan/",
    snippet:
      "Artikel resmi Telkom University Surabaya tentang software engineering dan peluang karier teknologi."
  }
];
const OFFICIAL_TELKOM_SEED_URLS = new Set(
  OFFICIAL_TELKOM_SEED_ARTICLES.map((article) => article.url)
);

function tokenize(value: string) {
  return value
    .toLowerCase()
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 4 && !SCORE_STOPWORDS.has(token));
}

function getSemanticTokens(keyword: string, context: string) {
  const haystack = ` ${keyword} ${context} `.toLowerCase();
  const tokens = new Set(tokenize(`${keyword} ${context}`));

  for (const group of TOPIC_ALIASES) {
    if (group.patterns.some((pattern) => haystack.includes(pattern))) {
      for (const term of group.terms) {
        tokens.add(term);
      }
    }
  }

  return tokens;
}

function getKeywordSemanticTokens(keyword: string) {
  return getSemanticTokens(keyword, "");
}

function getSeedTelkomArticles(keyword: string, context: string): SearchResult[] {
  const semanticTokens = getSemanticTokens(keyword, context);
  const haystack = ` ${keyword} ${context} `.toLowerCase();

  return OFFICIAL_TELKOM_SEED_ARTICLES.filter((article) =>
    article.patterns.some((pattern) => haystack.includes(pattern) || semanticTokens.has(pattern))
  ).map((article) => ({
    title: article.title,
    url: article.url,
    snippet: article.snippet,
    query: "official-seed"
  }));
}

function getMatchedTerms(article: TelkomArticleForScoring, keyword: string, context: string) {
  const contextTokens = getSemanticTokens(keyword, context);
  const titleTokens = tokenize(article.title);
  const summaryTokens = tokenize(article.summary);
  const articleTokens = new Set([...titleTokens, ...summaryTokens]);

  return [...contextTokens]
    .filter((token) => articleTokens.has(token))
    .slice(0, 8);
}

export function scoreTelkomArticle(
  article: TelkomArticleForScoring,
  keyword: string,
  context: string
) {
  const contextTokens = getSemanticTokens(keyword, context);
  const keywordSemanticTokens = getKeywordSemanticTokens(keyword);
  const titleTokens = tokenize(article.title);
  const summaryTokens = tokenize(article.summary);
  const keywordTokens = new Set(tokenize(keyword));

  let score = 0;
  for (const token of titleTokens) {
    if (contextTokens.has(token)) score += 5;
    if (keywordSemanticTokens.has(token)) score += 4;
  }
  for (const token of summaryTokens) {
    if (contextTokens.has(token)) score += 2;
    if (keywordSemanticTokens.has(token)) score += 1;
  }

  let keywordOverlap = 0;
  let semanticOverlap = 0;
  let keywordSemanticOverlap = 0;
  for (const token of [...titleTokens, ...summaryTokens]) {
    if (keywordTokens.has(token)) keywordOverlap += 1;
    if (contextTokens.has(token)) semanticOverlap += 1;
    if (keywordSemanticTokens.has(token)) keywordSemanticOverlap += 1;
  }

  const usagePenalty = article._count?.comments ? article._count.comments * 6 : 0;
  const sourceAdjustment =
    article.relevanceReason.includes("official-seed") ||
    OFFICIAL_TELKOM_SEED_URLS.has(article.url)
      ? -8
      : 3;
  if (keywordTokens.size > 0 && keywordOverlap === 0 && semanticOverlap < 2) {
    score -= 6;
  }
  if (keywordSemanticTokens.size > 0 && keywordSemanticOverlap === 0) {
    score -= 8;
  }
  return score + sourceAdjustment - usagePenalty;
}

function pickArticleTitle(inspectedTitle: string, fallbackTitle: string, url: string) {
  const normalized = inspectedTitle.trim();
  if (!normalized || normalized === url || normalized.startsWith("http")) {
    return fallbackTitle;
  }
  return normalized;
}

export function rankTelkomArticles(
  articles: TelkomArticleForScoring[],
  keyword: string,
  context: string
) {
  return articles
    .map((article) => {
      const relevanceScore = scoreTelkomArticle(article, keyword, context);
      const matchedTerms = getMatchedTerms(article, keyword, context);
      return {
        ...article,
        relevanceScore,
        matchedTerms,
        isSeedArticle:
          article.relevanceReason.includes("official-seed") ||
          OFFICIAL_TELKOM_SEED_URLS.has(article.url),
        meetsThreshold:
          relevanceScore >= MIN_RELEVANCE_SCORE ||
          (relevanceScore >= MIN_BEST_EFFORT_SCORE && matchedTerms.length >= 2)
      };
    })
    .sort((a, b) => {
      const scoreDiff = b.relevanceScore - a.relevanceScore;
      if (scoreDiff !== 0) return scoreDiff;
      return (a._count?.comments || 0) - (b._count?.comments || 0);
    });
}

export function selectBestTelkomArticle(
  articles: TelkomArticleForScoring[],
  keyword: string,
  context: string
) {
  if (!articles.length) return null;

  const ranked = rankTelkomArticles(articles, keyword, context);
  const best = ranked[0];
  if (best.relevanceScore < MIN_BEST_EFFORT_SCORE || best.matchedTerms.length < 2) {
    return null;
  }
  return best;
}

function isUsableTelkomArticleUrl(url: string, title: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const path = parsed.pathname.toLowerCase();
    const lowerTitle = title.toLowerCase();

    if (host !== "surabaya.telkomuniversity.ac.id") return false;
    if (path.endsWith(".pdf") || path.endsWith(".doc") || path.endsWith(".docx")) return false;
    if (path.includes("/wp-content/") || path.includes("/uploads/")) return false;
    if (lowerTitle.includes("(pdf)") || lowerTitle.includes("[pdf]")) return false;
    return true;
  } catch {
    return false;
  }
}

export async function ensureRelevantTelkomArticles({
  projectId,
  keyword,
  context
}: EnsureTelkomArticleInput) {
  let searchResults: SearchResult[] = [];
  try {
    searchResults = await searchTelkomArticles(keyword, context, TELKOM_LIVE_SEARCH_RESULTS);
  } catch (error) {
    console.warn(error instanceof Error ? error.message : error);
  }

  const usableSearchResults = searchResults.filter((result) =>
    isUsableTelkomArticleUrl(result.url, result.title)
  );
  const seedResults =
    usableSearchResults.length < TELKOM_SEED_MIN_LIVE_RESULTS
      ? getSeedTelkomArticles(keyword, context)
      : [];
  const seenUrls = new Set<string>();
  const results = [...usableSearchResults, ...seedResults].filter((result) => {
      if (seenUrls.has(result.url)) return false;
      seenUrls.add(result.url);
      return true;
    });
  const saved = [];

  for (const [index, result] of results.entries()) {
    if (!isUsableTelkomArticleUrl(result.url, result.title)) {
      continue;
    }
    const shouldInspect = index < TELKOM_ARTICLE_INSPECT_LIMIT;
    const inspected = shouldInspect
      ? await inspectPage(result.url).catch(() => ({
          title: result.title,
          summary: result.snippet,
          hasCommentForm: false,
          hasWebsiteField: false
        }))
      : {
          title: result.title,
          summary: result.snippet,
          hasCommentForm: false,
          hasWebsiteField: false
        };

    const articleTitle = pickArticleTitle(inspected.title, result.title, result.url);
    const sourceLabel = result.query === "official-seed" ? "official-seed" : "live-search";
    const article = await prisma.telkomArticle.upsert({
      where: {
        projectId_url: {
          projectId,
          url: result.url
        }
      },
      update: {
        title: articleTitle,
        summary: inspected.summary || result.snippet,
        relevanceReason: `Sumber: ${sourceLabel}. Query: ${result.query}. Direkomendasikan dari konteks kandidat: ${context.slice(0, 180)}`
      },
      create: {
        projectId,
        title: articleTitle,
        url: result.url,
        summary: inspected.summary || result.snippet,
        relevanceReason: `Sumber: ${sourceLabel}. Query: ${result.query}. Direkomendasikan dari konteks kandidat: ${context.slice(0, 180)}`
      }
    });
    saved.push(article);
  }

  return saved;
}
