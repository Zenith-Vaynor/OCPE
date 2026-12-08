const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const RUNNER_PATH = path.resolve(__dirname, '../engine/runner');
const TEMP_ROOT = path.resolve(__dirname, '../temp');

function normalizeOutput(text) {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

function sanitizeCompileError(stderr, jobDir) {
  return stderr.split(jobDir + path.sep).join('');
}

async function readFileSafe(filePath, maxChars = 10000) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return content.length > maxChars
      ? content.slice(0, maxChars) + '\n...[truncated]'
      : content;
  } catch {
    return '';
  }
}

async function runSingleTestCase({
  binaryPath,
  jobDir,
  index,
  testCase,
  safeTimeMs,
  safeMemMb,
}) {
  const inputPath = path.join(jobDir, `in_${index}.txt`);
  const outputPath = path.join(jobDir, `out_${index}.txt`);
  const errorPath = path.join(jobDir, `err_${index}.txt`);

  const input = typeof testCase.input === 'string' ? testCase.input : '';
  await fs.writeFile(inputPath, input, 'utf8');

  const { stdout } = await execFileAsync(
    RUNNER_PATH,
    [
      binaryPath,
      inputPath,
      outputPath,
      errorPath,
      String(safeTimeMs),
      String(safeMemMb),
    ],
    {
      timeout: safeTimeMs + 3000,
      maxBuffer: 1024 * 1024,
    }
  );

  const runResult = JSON.parse(stdout.trim());
  const [actualOutput, stderrOutput] = await Promise.all([
    readFileSafe(outputPath),
    readFileSafe(errorPath),
  ]);

  let verdict = runResult.verdict;
  const hasExpected =
    testCase.expectedOutput !== undefined && testCase.expectedOutput !== null;

  if (verdict === 'OK' && hasExpected) {
    const passed =
      normalizeOutput(actualOutput) === normalizeOutput(String(testCase.expectedOutput));
    verdict = passed ? 'AC' : 'WA';
  }

  return {
    testCase: index + 1,
    verdict,
    timeMs: runResult.timeMs,
    memoryKb: runResult.memoryKb,
    exitCode: runResult.exitCode,
    signal: runResult.signal,
    output: actualOutput,
    error: stderrOutput,
  };
}

async function evaluateSubmission({
  code,
  testCases = [{ input: '' }],
  timeLimitMs = 1000,
  memLimitMb = 256,
  stopOnFirstFailure = false,
  onTestCaseComplete,
}) {
  const jobId = crypto.randomUUID();
  const jobDir = path.join(TEMP_ROOT, jobId);
  const sourcePath = path.join(jobDir, 'solution.cpp');
  const binaryPath = path.join(jobDir, 'solution.out');

  const safeTimeMs = Math.min(Math.max(Number(timeLimitMs) || 1000, 100), 5000);
  const safeMemMb = Math.min(Math.max(Number(memLimitMb) || 256, 32), 512);

  try {
    // 1. Write source code once
    await fs.mkdir(jobDir, { recursive: true });
    await fs.writeFile(sourcePath, code, 'utf8');

    // 2. Compile once
    try {
      await execFileAsync('g++', ['-O2', sourcePath, '-o', binaryPath], {
        timeout: 10000,
        maxBuffer: 1024 * 1024,
      });
    } catch (compileErr) {
      const rawErr = compileErr.killed
        ? 'Compilation timed out (exceeded 10s).'
        : compileErr.stderr || compileErr.message;

      return {
        jobId,
        verdict: 'CE',
        passedCount: 0,
        totalCount: testCases.length,
        maxTimeMs: 0,
        maxMemoryKb: 0,
        compileError: sanitizeCompileError(rawErr, jobDir),
        results: [],
      };
    }

    // 3. Execute sequentially across all test cases
    const results = [];
    let passedCount = 0;
    let maxTimeMs = 0;
    let maxMemoryKb = 0;
    let firstFailureVerdict = null;

    for (let i = 0; i < testCases.length; i++) {
      const caseResult = await runSingleTestCase({
        binaryPath,
        jobDir,
        index: i,
        testCase: testCases[i],
        safeTimeMs,
        safeMemMb,
      });

      results.push(caseResult);
      if(typeof onTestCaseComplete === 'function'){
        await onTestCaseComplete({
          completed: i+1,
          total: testCases.length,
          caseResult,
        });
      }
      maxTimeMs = Math.max(maxTimeMs, caseResult.timeMs);
      maxMemoryKb = Math.max(maxMemoryKb, caseResult.memoryKb);

      const isPassing = caseResult.verdict === 'AC' || caseResult.verdict === 'OK';
      if (isPassing) {
        passedCount++;
      } else if (!firstFailureVerdict) {
        firstFailureVerdict = caseResult.verdict;
      }

      if (stopOnFirstFailure && !isPassing) {
        break;
      }
    }

    // 4. Compute aggregate verdict (AC if all cases matched expected output, else OK or first failure)
    let overallVerdict = firstFailureVerdict;
    if (!overallVerdict) {
      overallVerdict = results.every((r) => r.verdict === 'AC') ? 'AC' : 'OK';
    }

    return {
      jobId,
      verdict: overallVerdict,
      passedCount,
      totalCount: testCases.length,
      maxTimeMs,
      maxMemoryKb,
      compileError: '',
      results,
    };
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true });
  }
}

module.exports = { evaluateSubmission };