import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const STALE_JOB_MS = 3 * 60 * 1000;

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const job = await prisma.searchJob.findUnique({
    where: { id: jobId },
    include: {
      project: {
        include: {
          candidates: {
            where: {
              hasCommentForm: true,
              hasWebsiteField: true
            },
            orderBy: { createdAt: "desc" }
          }
        }
      }
    }
  });

  if (!job) {
    return NextResponse.json({ error: "Job tidak ditemukan." }, { status: 404 });
  }

  const isStale =
    ["queued", "running"].includes(job.status) &&
    Date.now() - job.updatedAt.getTime() > STALE_JOB_MS;

  const visibleJob = isStale
    ? await prisma.searchJob.update({
        where: { id: job.id },
        data: {
          status: "failed",
          progress: 100,
          message:
            "Pencarian terhenti karena server direstart atau worker berhenti. Jalankan pencarian baru untuk melanjutkan."
        }
      })
    : job;

  return NextResponse.json({
    job: {
      id: visibleJob.id,
      projectId: visibleJob.projectId,
      status: visibleJob.status,
      progress: visibleJob.progress,
      message: visibleJob.message,
      totalFound: visibleJob.totalFound,
      checkedCount: visibleJob.checkedCount,
      matchedCount: visibleJob.matchedCount,
      rejectedCount: visibleJob.rejectedCount,
      maxChecks: visibleJob.maxChecks,
      matchTarget: visibleJob.matchTarget
    },
    candidates: job.project.candidates
  });
}
