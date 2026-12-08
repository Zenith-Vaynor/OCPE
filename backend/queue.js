const { Queue } = require('bullmq');

const QUEUE_NAME = 'submissions';

const REDIS_CONNECTION = {
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT) || 6379,
};

const submissionQueue = new Queue(QUEUE_NAME, {
  connection: REDIS_CONNECTION,
  defaultJobOptions: {
    // Keep the finished job results in Redis for 1 hour (max 1000 jobs) so clients can poll them
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 3600, count: 1000 },
  },
});

module.exports = {
  QUEUE_NAME,
  REDIS_CONNECTION,
  submissionQueue,
};