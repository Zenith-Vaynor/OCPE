import { useEffect, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { api, connectSubmissionStream } from './api';
import VerdictPanel, { formatMemory, verdictTone } from './components/VerdictPanel';

const DEFAULT_TEMPLATE = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    // Write your code here

    return 0;
}
`;

function formatRelativeTime(isoString) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(isoString).toLocaleDateString();
}

export default function App() {
  const [problems, setProblems] = useState([]);
  const [activeSlug, setActiveSlug] = useState('');
  const [problem, setProblem] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [leftTab, setLeftTab] = useState('description'); // 'description' | 'submissions'

  const [codeBySlug, setCodeBySlug] = useState({});
  const [runState, setRunState] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  const wsRef = useRef(null);
  const submitRef = useRef(null);

  const currentCode = codeBySlug[activeSlug] ?? DEFAULT_TEMPLATE;

  // Initial load: problem list + recent submission history
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [{ problems: list }, { submissions: history }] = await Promise.all([
          api.getProblems(),
          api.getSubmissions(),
        ]);
        if (cancelled) return;
        setProblems(list);
        setSubmissions(history);
        if (list.length > 0) {
          setActiveSlug(list[0].slug);
        }
      } catch (err) {
        if (!cancelled) {
          setRunState({ status: 'FAILED', error: `Failed to reach OCPE API: ${err.message}` });
        }
      }
    }
    init();
    return () => {
      cancelled = true;
      wsRef.current?.close();
    };
  }, []);

  // Load full problem statement whenever activeSlug changes
  useEffect(() => {
    if (!activeSlug) return;
    let cancelled = false;
    api
      .getProblem(activeSlug)
      .then((data) => {
        if (!cancelled) setProblem(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setRunState({ status: 'FAILED', error: err.message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSlug]);

  async function refreshSubmissions() {
    try {
      const { submissions: history } = await api.getSubmissions();
      setSubmissions(history);
    } catch {
      // Keep existing history if refresh fails
    }
  }

  function applySubmissionSnapshot(sub) {
    const cases = Array.isArray(sub.results)
      ? sub.results.map((r) => ({
          testCase: r.testCase,
          verdict: r.verdict,
          timeMs: r.timeMs,
          memoryKb: r.memoryKb,
        }))
      : [];

    setRunState({
      submissionId: sub.id,
      status: sub.status,
      verdict: sub.verdict,
      passedCount: sub.passedCount,
      totalCount: sub.totalCount,
      maxTimeMs: sub.maxTimeMs,
      maxMemoryKb: sub.maxMemoryKb,
      compileError: sub.compileError || '',
      cases,
      error: '',
    });
  }

  async function handleSubmit() {
    if (!activeSlug || isSubmitting || !currentCode.trim()) return;

    wsRef.current?.close();
    setIsSubmitting(true);
    setRunState({
      status: 'QUEUED',
      verdict: null,
      passedCount: 0,
      totalCount: 0,
      cases: [],
      compileError: '',
      error: '',
    });

    try {
      const { submissionId } = await api.submitCode({
        problemSlug: activeSlug,
        code: currentCode,
      });

      wsRef.current = connectSubmissionStream(submissionId, {
        onMessage: (msg) => {
          if (msg.type === 'snapshot') {
            applySubmissionSnapshot(msg.submission);
            if (msg.submission.status === 'COMPLETED' || msg.submission.status === 'FAILED') {
              setIsSubmitting(false);
              refreshSubmissions();
            }
          } else if (msg.type === 'status') {
            setRunState((prev) => ({ ...(prev || {}), status: msg.status }));
          } else if (msg.type === 'progress') {
            setRunState((prev) => {
              const existing = prev?.cases || [];
              const nextCases = [
                ...existing.filter((c) => c.testCase !== msg.testCase),
                {
                  testCase: msg.testCase,
                  verdict: msg.verdict,
                  timeMs: msg.timeMs,
                  memoryKb: msg.memoryKb,
                },
              ].sort((a, b) => a.testCase - b.testCase);

              const passed = nextCases.filter((c) => c.verdict === 'AC' || c.verdict === 'OK').length;
              return {
                ...(prev || {}),
                status: 'RUNNING',
                totalCount: msg.total,
                passedCount: passed,
                cases: nextCases,
              };
            });
          } else if (msg.type === 'completed') {
            applySubmissionSnapshot(msg.submission);
            setIsSubmitting(false);
            refreshSubmissions();
          } else if (msg.type === 'failed' || msg.type === 'error') {
            setRunState((prev) => ({
              ...(prev || {}),
              status: 'FAILED',
              error: msg.error || 'Submission failed.',
            }));
            setIsSubmitting(false);
            refreshSubmissions();
          }
        },
        onError: (errMsg) => {
          setRunState((prev) => ({ ...(prev || {}), status: 'FAILED', error: errMsg }));
          setIsSubmitting(false);
        },
      });
    } catch (err) {
      setRunState({ status: 'FAILED', error: err.message });
      setIsSubmitting(false);
    }
  }

  submitRef.current = handleSubmit;

  async function handleInspectSubmission(id) {
    try {
      const sub = await api.getSubmission(id);
      if (sub.problem?.slug) {
        setActiveSlug(sub.problem.slug);
        setCodeBySlug((prev) => ({ ...prev, [sub.problem.slug]: sub.code }));
      }
      applySubmissionSnapshot(sub);
    } catch (err) {
      setRunState({ status: 'FAILED', error: err.message });
    }
  }

  function handleCopy(text, key) {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1200);
  }

  function handleEditorWillMount(monaco) {
    monaco.editor.defineTheme('ocpe-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '636E7B', fontStyle: 'italic' },
        { token: 'keyword', foreground: '79C0FF' },
        { token: 'type', foreground: '3DAEE9' },
        { token: 'string', foreground: 'A5D6FF' },
        { token: 'number', foreground: 'D2A8FF' },
      ],
      colors: {
        'editor.background': '#0E1117',
        'editor.foreground': '#E6EDF3',
        'editorLineNumber.foreground': '#485260',
        'editorLineNumber.activeForeground': '#8B949E',
        'editor.lineHighlightBackground': '#141922',
        'editor.selectionBackground': '#264F7866',
        'editorCursor.foreground': '#3DAEE9',
        'editorGutter.background': '#0E1117',
      },
    });
  }

  function handleEditorMount(editor, monaco) {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      submitRef.current?.();
    });
  }

  return (
    <div className="app-shell">
      {/* Slim Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-mark" />
            <span className="brand-name">OCPE</span>
          </div>

          <span className="divider" />

          <select
            className="problem-select"
            value={activeSlug}
            onChange={(e) => setActiveSlug(e.target.value)}
            aria-label="Select problem"
          >
            {problems.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.id}. {p.title}
              </option>
            ))}
          </select>
        </div>

        <div className="topbar-right">
          <span className="lang-pill mono">C++17 · g++ -O2</span>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setCodeBySlug((prev) => ({ ...prev, [activeSlug]: DEFAULT_TEMPLATE }))}
            disabled={isSubmitting}
          >
            Reset
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleSubmit}
            disabled={isSubmitting || !activeSlug}
          >
            {isSubmitting ? 'Judging...' : 'Submit'}
          </button>
        </div>
      </header>

      {/* Split IDE Workspace */}
      <main className="workspace">
        {/* Left Pane: Problem Description & Submission History */}
        <section className="left-pane">
          <div className="pane-tabs">
            <button
              type="button"
              className={`tab-btn ${leftTab === 'description' ? 'active' : ''}`}
              onClick={() => setLeftTab('description')}
            >
              Description
            </button>
            <button
              type="button"
              className={`tab-btn ${leftTab === 'submissions' ? 'active' : ''}`}
              onClick={() => {
                setLeftTab('submissions');
                refreshSubmissions();
              }}
            >
              Submissions
              <span className="tab-count mono">{submissions.length}</span>
            </button>
          </div>

          <div className="pane-scroll">
            {leftTab === 'description' && problem && (
              <div className="problem-body">
                <h1 className="problem-title">{problem.title}</h1>
                <div className="limits-row mono">
                  <span>Time {problem.timeLimitMs} ms</span>
                  <span className="sep">·</span>
                  <span>Memory {problem.memLimitMb} MB</span>
                </div>

                <p className="problem-desc">{problem.description}</p>

                {problem.testCases?.length > 0 && (
                  <div className="samples-section">
                    <h2 className="section-label">Sample Test Cases</h2>
                    {problem.testCases.map((tc) => (
                      <div key={tc.orderIndex} className="sample-card">
                        <div className="sample-col">
                          <div className="sample-head">
                            <span>Input</span>
                            <button
                              type="button"
                              className="copy-btn"
                              onClick={() => handleCopy(tc.input, `in-${tc.orderIndex}`)}
                            >
                              {copiedKey === `in-${tc.orderIndex}` ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <pre className="sample-pre mono">{tc.input}</pre>
                        </div>

                        <div className="sample-col">
                          <div className="sample-head">
                            <span>Expected Output</span>
                            <button
                              type="button"
                              className="copy-btn"
                              onClick={() => handleCopy(tc.expectedOutput, `out-${tc.orderIndex}`)}
                            >
                              {copiedKey === `out-${tc.orderIndex}` ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <pre className="sample-pre mono">{tc.expectedOutput}</pre>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {leftTab === 'submissions' && (
              <div className="submissions-list">
                {submissions.length === 0 ? (
                  <div className="empty-history muted">No submissions yet.</div>
                ) : (
                  submissions.map((sub) => {
                    const tone = verdictTone(sub.verdict, sub.status);
                    const isSelected = runState?.submissionId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        className={`sub-row ${isSelected ? 'selected' : ''}`}
                        onClick={() => handleInspectSubmission(sub.id)}
                      >
                        <div className="sub-row-top">
                          <span className="sub-problem">{sub.problem?.title || 'Problem'}</span>
                          <span className={`badge mono tone-${tone}`}>
                            {sub.verdict || sub.status}
                          </span>
                        </div>
                        <div className="sub-row-meta mono">
                          <span>
                            {sub.passedCount}/{sub.totalCount} cases
                          </span>
                          <span className="sep">·</span>
                          <span>{sub.maxTimeMs} ms</span>
                          <span className="sep">·</span>
                          <span>{formatMemory(sub.maxMemoryKb)}</span>
                          <span className="sub-time">{formatRelativeTime(sub.createdAt)}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Pane: Monaco Code Editor + Live Verdict Drawer */}
        <section className="right-pane">
          <div className="editor-wrap">
            <Editor
              height="100%"
              defaultLanguage="cpp"
              theme="ocpe-dark"
              value={currentCode}
              onChange={(val) => setCodeBySlug((prev) => ({ ...prev, [activeSlug]: val ?? '' }))}
              beforeMount={handleEditorWillMount}
              onMount={handleEditorMount}
              options={{
                fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
                fontSize: 13.5,
                lineHeight: 22,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                padding: { top: 14, bottom: 14 },
                renderLineHighlight: 'line',
                tabSize: 4,
                automaticLayout: true,
                cursorBlinking: 'smooth',
              }}
            />
          </div>

          <VerdictPanel runState={runState} />
        </section>
      </main>
    </div>
  );
}