import { notFound } from "next/navigation";
import { CandidateActions } from "@/components/candidate-actions";
import { NotesForm } from "@/components/notes-form";
import { AppShell } from "@/components/shell";
import { StatusBadge } from "@/components/status-badge";
import { prisma } from "@/lib/prisma";
import { rankTelkomArticles } from "@/lib/telkom-articles";

export default async function CandidatePage({
  params
}: {
  params: Promise<{ candidateId: string }>;
}) {
  const { candidateId } = await params;
  const id = Number(candidateId);
  if (!Number.isFinite(id)) notFound();

  const candidate = await prisma.candidateWebsite.findUnique({
    where: { id },
    include: {
      project: {
        include: {
          articles: {
            include: {
              _count: {
                select: { comments: true }
              }
            },
            orderBy: { updatedAt: "desc" },
            take: 8
          }
        }
      },
      comments: {
        orderBy: { createdAt: "desc" },
        include: { telkomArticle: true }
      }
    }
  });

  if (!candidate) notFound();

  const telkomContext = [
    candidate.project.keyword,
    candidate.title,
    candidate.snippet,
    candidate.url
  ]
    .filter(Boolean)
    .join(" ");
  const rankedTelkomArticles = rankTelkomArticles(
    candidate.project.articles,
    candidate.project.keyword,
    telkomContext
  ).slice(0, 6);

  return (
    <AppShell>
      <div className="mx-auto grid max-w-5xl gap-6">
        <section className="grid gap-4 lg:grid-cols-[1fr_auto]">
          <div>
            <p className="text-xs font-black uppercase text-brand">Detail kandidat</p>
            <h1 className="mt-2 text-3xl font-black">{candidate.title}</h1>
            <a className="mt-2 block break-all text-sm text-brand" href={candidate.url} target="_blank">
              {candidate.url}
            </a>
          </div>
          <div className="flex items-start">
            <StatusBadge status={candidate.status} />
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="card p-4">
            <span className="text-sm text-muted">Ada form komentar</span>
            <strong className="mt-2 block text-2xl">
              {candidate.hasCommentForm ? "Ya" : "Tidak"}
            </strong>
          </div>
          <div className="card p-4">
            <span className="text-sm text-muted">Ada field website</span>
            <strong className="mt-2 block text-2xl">
              {candidate.hasWebsiteField ? "Ya" : "Tidak"}
            </strong>
          </div>
          <div className="card p-4">
            <span className="text-sm text-muted">Domain</span>
            <strong className="mt-2 block text-2xl">{candidate.domain || "-"}</strong>
          </div>
        </section>

        <section className="card grid gap-4 p-5">
          <h2 className="text-xl font-black">Aksi</h2>
          <CandidateActions candidateId={candidate.id} />
          <NotesForm candidateId={candidate.id} initialNotes={candidate.notes || ""} />
        </section>

        <section className="card grid gap-4 p-5">
          <div>
            <h2 className="text-xl font-black">Rekomendasi artikel Telkom</h2>
            <p className="mt-1 text-sm text-muted">
              Artikel hanya dipakai jika berasal dari domain resmi dan cukup relevan dengan kandidat.
            </p>
          </div>
          {rankedTelkomArticles.length > 0 ? (
            <div className="grid gap-3">
              {rankedTelkomArticles.map((article) => (
                <div className="grid gap-2 border-t border-slate-200 pt-3" key={article.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <a className="font-black text-brand" href={article.url} target="_blank">
                      {article.title}
                    </a>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-600">
                      {article.isSeedArticle ? "Cadangan resmi" : "Live search"}
                    </span>
                    <span
                      className={
                        article.meetsThreshold
                          ? "rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700"
                          : "rounded-full bg-amber-50 px-3 py-1 text-xs font-black text-amber-700"
                      }
                    >
                      {article.meetsThreshold ? "Lolos relevansi" : "Belum cukup relevan"}
                    </span>
                    <span className="text-xs text-muted">Skor {article.relevanceScore}</span>
                  </div>
                  <p className="text-sm text-muted">{article.summary}</p>
                  {article.matchedTerms.length > 0 && (
                    <p className="text-xs text-muted">
                      Kata yang cocok: {article.matchedTerms.join(", ")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-muted">
              Belum ada artikel Telkom tersimpan untuk kandidat ini. Klik Generate Komentar untuk mencari artikel
              resmi yang paling relevan terlebih dahulu.
            </p>
          )}
        </section>

        <section className="grid gap-3">
          <h2 className="text-xl font-black">Riwayat komentar AI</h2>
          {candidate.comments.map((comment) => (
            <article className="card p-5" key={comment.id}>
              <p className="whitespace-pre-wrap leading-7">{comment.generatedComment}</p>
              <div className="mt-4 grid gap-2 rounded-lg bg-slate-50 p-4 text-sm">
                <p>
                  <strong>Anchor text:</strong> {comment.suggestedAnchorText}
                </p>
                {comment.telkomArticle && (
                  <p>
                    <strong>Artikel Telkom:</strong>{" "}
                    <a className="text-brand" href={comment.telkomArticle.url} target="_blank">
                      {comment.telkomArticle.title}
                    </a>
                  </p>
                )}
                {!comment.telkomArticle && (
                  <p>
                    <strong>Artikel Telkom:</strong> Tidak dipakai karena belum ada artikel resmi yang cukup relevan.
                  </p>
                )}
                <p>
                  <strong>Catatan etika SEO:</strong> {comment.ethicalNote}
                </p>
              </div>
            </article>
          ))}
          {candidate.comments.length === 0 && (
            <p className="card p-5 text-sm text-muted">
              Belum ada komentar. Klik Generate Komentar untuk membuat draft.
            </p>
          )}
        </section>
      </div>
    </AppShell>
  );
}
