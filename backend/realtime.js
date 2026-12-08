const { WebSocketServer, WebSocket } = require('ws');
const { QueueEvents } = require('bullmq');
const { QUEUE_NAME, REDIS_CONNECTION } = require('./queue');
const { prisma } = require('./db');

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function attachRealtime(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const subscribers = new Map(); // submissionId -> Set<WebSocket>

  function addSubscriber(submissionId, ws) {
    if (!subscribers.has(submissionId)) {
      subscribers.set(submissionId, new Set());
    }
    subscribers.get(submissionId).add(ws);
  }

  function removeSubscriber(submissionId, ws) {
    const set = subscribers.get(submissionId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      subscribers.delete(submissionId);
    }
  }

  function broadcast(submissionId, payload, closeAfter = false) {
    const set = subscribers.get(submissionId);
    if (!set) return;

    for (const ws of [...set]) {
      sendJson(ws, payload);
      if (closeAfter && ws.readyState === WebSocket.OPEN) {
        ws.close(1000, 'Submission finalized');
      }
    }

    if (closeAfter) {
      subscribers.delete(submissionId);
    }
  }

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const submissionId = url.searchParams.get('submissionId');

    if (!submissionId) {
      sendJson(ws, { type: 'error', error: 'Missing submissionId query parameter.' });
      ws.close(1008, 'Missing submissionId');
      return;
    }

    // Subscribe BEFORE querying PostgreSQL so fast events are never missed mid-query
    addSubscriber(submissionId, ws);
    ws.on('close', () => removeSubscriber(submissionId, ws));

    try {
      const submission = await prisma.submission.findUnique({
        where: { id: submissionId },
        include: { problem: { select: { slug: true, title: true } } },
      });

      if (!submission) {
        sendJson(ws, { type: 'error', error: 'Submission not found.' });
        ws.close(1008, 'Submission not found');
        return;
      }

      sendJson(ws, { type: 'snapshot', submission });

      if (submission.status === 'COMPLETED' || submission.status === 'FAILED') {
        ws.close(1000, 'Submission already finalized');
      }
    } catch (err) {
      console.error('[Realtime] Snapshot lookup failed:', err);
      sendJson(ws, { type: 'error', error: 'Failed to load submission.' });
      ws.close(1011, 'Internal server error');
    }
  });

  // Listen to BullMQ job lifecycle events published by worker.js over Valkey
  const queueEvents = new QueueEvents(QUEUE_NAME, { connection: REDIS_CONNECTION });

  queueEvents.on('error', (err) => {
    console.error('[Realtime] QueueEvents error:', err.message);
  });

  queueEvents.on('active', ({ jobId }) => {
    broadcast(jobId, {
      type: 'status',
      submissionId: jobId,
      status: 'RUNNING',
    });
  });

  queueEvents.on('progress', ({ jobId, data }) => {
    broadcast(jobId, {
      type: 'progress',
      submissionId: jobId,
      ...data,
    });
  });

  queueEvents.on('completed', async ({ jobId }) => {
    if (!subscribers.has(jobId)) return;
    try {
      const submission = await prisma.submission.findUnique({
        where: { id: jobId },
        include: { problem: { select: { slug: true, title: true } } },
      });
      if (submission) {
        broadcast(jobId, { type: 'completed', submission }, true);
      }
    } catch (err) {
      console.error('[Realtime] Completed lookup failed:', err);
    }
  });

  queueEvents.on('failed', ({ jobId, failedReason }) => {
    if (!subscribers.has(jobId)) return;
    broadcast(
      jobId,
      {
        type: 'failed',
        submissionId: jobId,
        status: 'FAILED',
        error: failedReason || 'Internal evaluation failure.',
      },
      true
    );
  });

  return {
    close: async () => {
      await queueEvents.close();
      wss.close();
    },
  };
}

module.exports = { attachRealtime };