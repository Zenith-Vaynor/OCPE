const http = require('http');
const express = require('express');
const { submissionQueue } = require('./queue');
const { prisma } = require('./db');
const { attachRealtime } = require('./realtime');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'ocpe-api' });
});

app.get('/problems', async (req, res) => {
  try {
    const problems = await prisma.problem.findMany({
      select: {
        id: true,
        slug: true,
        title: true,
        timeLimitMs: true,
        memLimitMb: true,
      },
      orderBy: { id: 'asc' },
    });
    res.json({ problems });
  } catch (err) {
    console.error('List problems error:', err);
    res.status(500).json({ error: 'Failed to load problems.' });
  }
});

app.get('/problems/:slug', async (req, res) => {
  try {
    const problem = await prisma.problem.findUnique({
      where: { slug: req.params.slug },
      include: {
        testCases: {
          where: { isSample: true },
          orderBy: { orderIndex: 'asc' },
          select: { orderIndex: true, input: true, expectedOutput: true },
        },
      },
    });

    if (!problem) {
      return res.status(404).json({ error: 'Problem not found.' });
    }

    res.json(problem);
  } catch (err) {
    console.error('Get problem error:', err);
    res.status(500).json({ error: 'Failed to load problem.' });
  }
});

app.post('/submit', async (req, res) => {
  const { problemSlug, code, stopOnFirstFailure = false } = req.body;

  if (typeof problemSlug !== 'string' || problemSlug.trim().length === 0) {
    return res.status(400).json({ error: 'Field "problemSlug" is required.' });
  }
  if (typeof code !== 'string' || code.trim().length === 0) {
    return res.status(400).json({ error: 'Field "code" must be a non-empty string.' });
  }

  try {
    const problem = await prisma.problem.findUnique({
      where: { slug: problemSlug.trim() },
      include: {
        testCases: { orderBy: { orderIndex: 'asc' } },
      },
    });

    if (!problem) {
      return res.status(404).json({ error: `Problem "${problemSlug}" not found.` });
    }
    if (problem.testCases.length === 0) {
      return res.status(400).json({ error: 'Problem has no test cases configured.' });
    }

    const submission = await prisma.submission.create({
      data: {
        problemId: problem.id,
        code,
        status: 'QUEUED',
        totalCount: problem.testCases.length,
      },
    });

    await submissionQueue.add(
      'evaluate',
      {
        submissionId: submission.id,
        code,
        testCases: problem.testCases.map((tc) => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput,
        })),
        timeLimitMs: problem.timeLimitMs,
        memLimitMb: problem.memLimitMb,
        stopOnFirstFailure: Boolean(stopOnFirstFailure),
      },
      { jobId: submission.id }
    );

    return res.status(202).json({
      submissionId: submission.id,
      status: submission.status,
      statusUrl: `/submissions/${submission.id}`,
      wsUrl: `/ws?submissionId=${submission.id}`,
    });
  } catch (err) {
    console.error('Submit error:', err);
    return res.status(500).json({ error: 'Failed to create submission.' });
  }
});

app.get('/submissions', async (req, res) => {
  try {
    const submissions = await prisma.submission.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        verdict: true,
        passedCount: true,
        totalCount: true,
        maxTimeMs: true,
        maxMemoryKb: true,
        createdAt: true,
        problem: { select: { slug: true, title: true } },
      },
    });
    res.json({ submissions });
  } catch (err) {
    console.error('List submissions error:', err);
    res.status(500).json({ error: 'Failed to load submissions.' });
  }
});

app.get('/submissions/:id', async (req, res) => {
  try {
    const submission = await prisma.submission.findUnique({
      where: { id: req.params.id },
      include: {
        problem: { select: { slug: true, title: true } },
      },
    });

    if (!submission) {
      return res.status(404).json({ error: 'Submission not found.' });
    }

    res.json(submission);
  } catch (err) {
    console.error('Get submission error:', err);
    res.status(500).json({ error: 'Failed to load submission.' });
  }
});

const server = http.createServer(app);
const realtime = attachRealtime(server);

server.listen(PORT, () => {
  console.log(`OCPE API + WebSocket server listening on http://localhost:${PORT}`);
});

async function shutdown() {
  console.log('\n[API] Shutting down gracefully...');
  await realtime.close();
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);