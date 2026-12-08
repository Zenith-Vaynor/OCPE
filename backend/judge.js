const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const RUNNER_PATH = path.resolve(__dirname, '../engine/runner');
const TEMP_ROOT = path.resolve(__dirname, '../temp');

// Normalizing line endings and trailing whitespace like standard online judges
function normalizeOutput(text){
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

async function readFileSafe(filePath, maxChars = 10000){
  try{
    const content = await fs.readFile(filePath, 'utf8');
    return content.length > maxChars
      ? content.slice(0, maxChars) + '\n...[truncated]'
      : content;
  }catch{
    return '';
  }
}

async function evaluateSubmission({
  code,
  input = '',
  expectedOutput,
  timeLimitMs = 1000,
  memLimitMb = 256,
}) {
  const jobId = crypto.randomUUID();
  const jobDir = path.join(TEMP_ROOT, jobId);

  const sourcePath = path.join(jobDir, 'solution.cpp');
  const binaryPath = path.join(jobDir, 'solution.out');
  const inputPath = path.join(jobDir, 'in.txt');
  const outputPath = path.join(jobDir, 'out.txt');
  const errorPath = path.join(jobDir, 'err.txt');

  // Clamping limits so clients cannot request unbounded CPU or RAM
  const safeTimeMs = Math.min(Math.max(Number(timeLimitMs) || 1000, 100), 5000);
  const safeMemMb = Math.min(Math.max(Number(memLimitMb) || 256, 32), 512);

  try{
    // 1. Create isolated workspace and write source + stdin
    await fs.mkdir(jobDir, { recursive: true });
    await Promise.all([
      fs.writeFile(sourcePath, code, 'utf8'),
      fs.writeFile(inputPath, input, 'utf8'),
    ]);

    // Compiling with g++
    try{
      await execFileAsync('g++', ['-O2', sourcePath, '-o', binaryPath], {
        timeout: 10000,
        maxBuffer: 1024 * 1024,
      });
    }catch(compileErr){
      return{
        jobId,
        verdict: 'CE',
        timeMs: 0,
        memoryKb: 0,
        output: '',
        error: compileErr.killed
          ? 'Compilation timed out (exceeded 10s).'
          : compileErr.stderr || compileErr.message,
      };
    }

    // Executing compiled binary inside our C++ POSIX sandbox runner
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

    // Comparing o/p when expectedOutput is provided
    let finalVerdict = runResult.verdict;
    if (finalVerdict === 'OK' && expectedOutput !== undefined && expectedOutput !== null){
      const passed =
        normalizeOutput(actualOutput) === normalizeOutput(String(expectedOutput));
      finalVerdict = passed ? 'AC' : 'WA';
    }

    return{
      jobId,
      verdict: finalVerdict,
      timeMs: runResult.timeMs,
      memoryKb: runResult.memoryKb,
      exitCode: runResult.exitCode,
      signal: runResult.signal,
      output: actualOutput,
      error: stderrOutput,
    };
  }finally{
    // Always clean up temp files, even on CE, TLE, or unexpected errors
    await fs.rm(jobDir, { recursive: true, force: true });
  }
}

module.exports = { evaluateSubmission };