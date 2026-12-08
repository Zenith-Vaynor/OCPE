const { Worker } = require('bullmq');
const { evaluateSubmission } = require('./judge');
const { QUEUE_NAME, REDIS_CONNECTION } = require('./queue');

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY) || 2;

const worker = new Worker(
  QUEUE_NAME,
  async (job) => {
    console.log(`[Worker] Starting job ${job.id} (${job.data.testCases.length} test case(s))`);
    const result = await evaluateSubmission(job.data);
    return {
      ...result,
      jobId: job.id,
    };
  },
  {
    connection: REDIS_CONNECTION,
    concurrency: CONCURRENCY,
  }
);

worker.on('completed', (job, result) => {
  console.log(
    `[Worker] Completed job ${job.id} -> ${result.verdict} (${result.passedCount}/${result.totalCount})`
  );
});

worker.on('failed', (job, err) => {
  console.error(`[Worker] Failed job ${job?.id}:`, err.message);
});

// Finish active judge runs cleanly on Ctrl+C
async function shutdown() {
  console.log('\n[Worker] Shutting down...');
  await worker.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`OCPE worker listening on queue "${QUEUE_NAME}" (concurrency: ${CONCURRENCY})`);