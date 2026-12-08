const express = require('express');
const { submissionQueue } = require('./queue');

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_TEST_CASES = 50;

app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'ocpe-api' });
});

app.post('/submit', async (req, res) => {
  const {
    code,
    testCases,
    input,
    expectedOutput,
    timeLimitMs,
    memLimitMb,
    stopOnFirstFailure = false,
  } = req.body;

  if (typeof code !== 'string' || code.trim().length === 0) {
    return res.status(400).json({ error: 'Field "code" must be a non-empty string.' });
  }

  let normalizedCases;

  if (testCases !== undefined) {
    if (!Array.isArray(testCases) || testCases.length === 0) {
      return res.status(400).json({ error: 'Field "testCases" must be a non-empty array.' });
    }
    if (testCases.length > MAX_TEST_CASES) {
      return res
        .status(400)
        .json({ error: `A maximum of ${MAX_TEST_CASES} test cases is allowed per submission.` });
    }
    for (let i = 0; i < testCases.length; i++) {
      if (typeof testCases[i] !== 'object' || testCases[i] === null) {
        return res.status(400).json({ error: `testCases[${i}] must be an object.` });
      }
    }
    normalizedCases = testCases;
  } else {
    normalizedCases = [
      {
        input: typeof input === 'string' ? input : '',
        expectedOutput,
      },
    ];
  }

  try {
    const job = await submissionQueue.add('evaluate', {
      code,
      testCases: normalizedCases,
      timeLimitMs,
      memLimitMb,
      stopOnFirstFailure: Boolean(stopOnFirstFailure),
    });

    return res.status(202).json({
      jobId: job.id,
      status: 'queued',
      statusUrl: `/submissions/${job.id}`,
    });
  } catch (err) {
    console.error('Enqueue error:', err);
    return res.status(500).json({ error: 'Failed to enqueue submission.' });
  }
});

app.get('/submissions/:jobId', async (req, res) => {
  try {
    const job = await submissionQueue.getJob(req.params.jobId);

    if (!job) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    const state = await job.getState();

    if (state === 'completed') {
      return res.status(200).json({
        jobId: job.id,
        status: 'completed',
        result: job.returnvalue,
      });
    }

    if (state === 'failed') {
      return res.status(200).json({
        jobId: job.id,
        status: 'failed',
        error: job.failedReason || 'Unknown worker failure.',
      });
    }

    return res.status(200).json({
      jobId: job.id,
      status: state,
    });
  } catch (err) {
    console.error('Status lookup error:', err);
    return res.status(500).json({ error: 'Failed to retrieve submission status.' });
  }
});

app.listen(PORT, () => {
  console.log(`OCPE API listening on http://localhost:${PORT}`);
});