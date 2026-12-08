const express = require('express');
const { evaluateSubmission } = require('./judge');

const app = express();
const PORT = process.env.PORT || 3000;

// Parsing incoming JSON payloads (up to 1 MB)
app.use(express.json({ limit: '1mb' }));

// Health check route
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'ocpe-api' });
});

// Submission evaluation route
app.post('/submit', async (req, res) => {
  const { code, input, expectedOutput, timeLimitMs, memLimitMb } = req.body;

  if(typeof code !== 'string' || code.trim().length === 0){
    return res.status(400).json({ error: 'Field "code" must be a non-empty string.' });
  }

  try{
    const result = await evaluateSubmission({
      code,
      input: typeof input === 'string' ? input : '',
      expectedOutput,
      timeLimitMs,
      memLimitMb,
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