const VERDICT_LABELS = {
  AC: 'Accepted',
  WA: 'Wrong Answer',
  TLE: 'Time Limit Exceeded',
  RE: 'Runtime Error',
  CE: 'Compilation Error',
  OK: 'Executed',
};

export function formatMemory(kb) {
  if (!kb || kb <= 0) return '—';
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function verdictTone(verdict, status) {
  if (verdict === 'AC' || verdict === 'OK') return 'pass';
  if (verdict === 'TLE') return 'warn';
  if (verdict === 'WA' || verdict === 'RE' || verdict === 'CE' || status === 'FAILED') return 'fail';
  return 'active';
}

export default function VerdictPanel({ runState }) {
  if (!runState) {
    return (
      <div className="verdict-panel verdict-empty">
        <span className="muted">
          Press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> or click <strong>Submit</strong> to evaluate your solution.
        </span>
      </div>
    );
  }

  const { status, verdict, passedCount, totalCount, maxTimeMs, maxMemoryKb, compileError, cases, error } =
    runState;

  const isRunning = status === 'QUEUED' || status === 'RUNNING';
  const tone = verdictTone(verdict, status);
  const title = isRunning
    ? status === 'QUEUED'
      ? 'Queued for execution'
      : 'Running test cases'
    : error
      ? 'Execution failed'
      : VERDICT_LABELS[verdict] || verdict || status;

  return (
    <div className="verdict-panel">
      <div className="verdict-header">
        <div className="verdict-title-row">
          <span className={`status-dot tone-${tone} ${isRunning ? 'pulse' : ''}`} />
          <span className={`verdict-title tone-${tone}`}>{title}</span>
          {verdict && !isRunning && <span className={`badge tone-${tone}`}>{verdict}</span>}
        </div>

        <div className="verdict-metrics mono">
          {totalCount > 0 && (
            <span>
              {passedCount ?? 0}/{totalCount} passed
            </span>
          )}
          {!isRunning && verdict !== 'CE' && (
            <>
              <span className="sep">·</span>
              <span>{maxTimeMs ?? 0} ms</span>
              <span className="sep">·</span>
              <span>{formatMemory(maxMemoryKb)}</span>
            </>
          )}
        </div>
      </div>

      {error && <pre className="console-error mono">{error}</pre>}

      {compileError && <pre className="console-error mono">{compileError}</pre>}

      {!compileError && cases && cases.length > 0 && (
        <div className="case-grid">
          {cases.map((c) => {
            const caseTone = verdictTone(c.verdict);
            return (
              <div key={c.testCase} className="case-chip">
                <span className="case-index mono">#{c.testCase}</span>
                <span className={`case-verdict mono tone-${caseTone}`}>{c.verdict}</span>
                <span className="case-stat mono">{c.timeMs} ms</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}