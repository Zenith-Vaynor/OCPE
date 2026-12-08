const express = require('express');
const { evaluateSubmission } = require('./judge');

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
    const result = await evaluateSubmission({
      code,
      testCases: normalizedCases,
      timeLimitMs,
      memLimitMb,
      stopOnFirstFailure: Boolean(stopOnFirstFailure),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('Evaluation error:', err);
    return res.status(500).json({ error: 'Internal evaluation failure.' });
  }
});

app.listen(PORT, () => {
  console.log(`OCPE server listening on http://localhost:${PORT}`);
});