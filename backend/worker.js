const { Worker } = require('bullmq');
const { evaluateSubmission } = require('./judge');
const { QUEUE_NAME, REDIS_CONNECTION } = require('./queue');
const { prisma } = require('./db');

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY) || 2;

const worker = new Worker(
  QUEUE_NAME,
  async (job) => {
    const { submissionId, code, testCases, timeLimitMs, memLimitMb, stopOnFirstFailure } =
      job.data;

    console.log(`[Worker] Starting submission ${submissionId} (${testCases.length} test case(s))`);

    await prisma.submission.update({
      where: { id: submissionId },
      data: { status: 'RUNNING' },
    });

    try {
      const result = await evaluateSubmission({
        code,
        testCases,
        timeLimitMs,
        memLimitMb,
        stopOnFirstFailure,
        onTestCaseComplete: async ({ completed, total, caseResult }) => {
          await job.updateProgress({
            completed,
            total,
            testCases: caseResult.testCase,
            verdict: caseResult.verdict,
            timeMs: caseResult.timeMs,
            memoryKb: caseResult.memoryKb,
          });
        },
      });

      await prisma.submission.update({
        where: { id: submissionId },
        data: {
          status: 'COMPLETED',
          verdict: result.verdict,
          passedCount: result.passedCount,
          totalCount: result.totalCount,
          maxTimeMs: result.maxTimeMs,
          maxMemoryKb: result.maxMemoryKb,
          compileError: result.compileError || '',
          results: result.results,
        },
      });

      return { ...result, submissionId };
    } catch (err) {
      await prisma.submission.update({
        where: { id: submissionId },
        data: {
          status: 'FAILED',
          compileError: err.message || 'Internal worker failure',
        },
      });
      throw err;
    }
  },
  {
    connection: REDIS_CONNECTION,
    concurrency: CONCURRENCY,
  }
);

worker.on('completed', (job, result) => {
  console.log(
    `[Worker] Completed ${result.submissionId} -> ${result.verdict} (${result.passedCount}/${result.totalCount})`
  );
});

worker.on('failed', (job, err) => {
  console.error(`[Worker] Failed job ${job?.id}:`, err.message);
});

async function shutdown() {
  console.log('\n[Worker] Shutting down gracefully...');
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`OCPE worker listening on queue "${QUEUE_NAME}" (concurrency: ${CONCURRENCY})`);