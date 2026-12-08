require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const starterProblems = [
  {
    slug: 'a-plus-b',
    title: 'A + B Problem',
    description:
      'Given two 64-bit signed integers A and B separated by a space, output their sum A + B.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      { input: '2 3\n', expectedOutput: '5\n', isSample: true, orderIndex: 1 },
      { input: '-10 25\n', expectedOutput: '15\n', isSample: false, orderIndex: 2 },
      {
        input: '2000000000 2000000000\n',
        expectedOutput: '4000000000\n',
        isSample: false,
        orderIndex: 3,
      },
    ],
  },
  {
    slug: 'max-subarray',
    title: 'Maximum Subarray Sum',
    description:
      'Given an integer N followed by N integers, output the maximum sum of a non-empty contiguous subarray.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      { input: '5\n-2 1 -3 4 5\n', expectedOutput: '9\n', isSample: true, orderIndex: 1 },
      { input: '4\n-5 -2 -8 -1\n', expectedOutput: '-1\n', isSample: false, orderIndex: 2 },
      { input: '6\n3 -2 5 -1 2 -4\n', expectedOutput: '7\n', isSample: false, orderIndex: 3 },
    ],
  },
];

async function main() {
  for (const p of starterProblems) {
    const existing = await prisma.problem.findUnique({ where: { slug: p.slug } });
    if (existing) {
      console.log(`Skipping existing problem: ${p.slug}`);
      continue;
    }

    await prisma.problem.create({
      data: {
        slug: p.slug,
        title: p.title,
        description: p.description,
        timeLimitMs: p.timeLimitMs,
        memLimitMb: p.memLimitMb,
        testCases: { create: p.testCases },
      },
    });
    console.log(`Seeded problem: ${p.slug}`);
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });