try {
  process.loadEnvFile();
} catch {
  // In Docker, DATABASE_URL is provided directly via container environment variables
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Generates a large hidden test case (n = 70,000) where n*(n+1)/2 exceeds 32-bit int
function buildMissingNumberStressCase(n, missing) {
  const nums = [];
  for (let i = n; i >= 1; i--) {
    if (i !== missing) nums.push(i);
  }
  return {
    orderIndex: 4,
    input: `${n}\n${nums.join(' ')}\n`,
    expectedOutput: `${missing}\n`,
    isSample: false,
  };
}

const PROBLEMS = [
  {
    slug: 'a-plus-b',
    title: 'A + B Problem',
    description:
      'Given two 64-bit signed integers A and B separated by a space, output their sum A + B.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      { orderIndex: 1, input: '2 3\n', expectedOutput: '5\n', isSample: true },
      { orderIndex: 2, input: '-10 25\n', expectedOutput: '15\n', isSample: false },
      {
        orderIndex: 3,
        input: '2000000000 2000000000\n',
        expectedOutput: '4000000000\n',
        isSample: false,
      },
    ],
  },
  {
    slug: 'max-subarray',
    title: 'Maximum Subarray Sum',
    description:
      'Given an array of n integers, find the maximum possible sum of a contiguous non-empty subarray.\n\nInput:\nLine 1: integer n (1 <= n <= 200000)\nLine 2: n space-separated integers (-10^9 <= a_i <= 10^9)\n\nOutput:\nA single integer representing the maximum subarray sum.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      {
        orderIndex: 1,
        input: '8\n-1 3 -2 5 3 -5 2 2\n',
        expectedOutput: '9\n',
        isSample: true,
      },
      {
        orderIndex: 2,
        input: '5\n-5 -2 -9 -1 -4\n',
        expectedOutput: '-1\n',
        isSample: false,
      },
      {
        orderIndex: 3,
        input: '4\n1000000000 1000000000 -1 1000000000\n',
        expectedOutput: '2999999999\n',
        isSample: false,
      },
    ],
  },
  {
    slug: 'missing-number',
    title: 'Missing Number',
    description:
      'You are given all integers between 1 and n except one. Find the missing number.\n\nInput:\nLine 1: integer n (2 <= n <= 200000)\nLine 2: n - 1 distinct space-separated integers from 1 to n\n\nOutput:\nPrint the single missing integer.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      { orderIndex: 1, input: '5\n2 3 1 5\n', expectedOutput: '4\n', isSample: true },
      { orderIndex: 2, input: '2\n2\n', expectedOutput: '1\n', isSample: false },
      { orderIndex: 3, input: '6\n1 4 2 5 3\n', expectedOutput: '6\n', isSample: false },
      buildMissingNumberStressCase(70000, 54321),
    ],
  },
  {
    slug: 'valid-brackets',
    title: 'Valid Bracket Sequence',
    description:
      'Given a string consisting solely of the characters (, ), [, ], {, and }, determine whether every opening bracket is closed by the same type of bracket in the correct order.\n\nInput:\nLine 1: non-empty bracket string s (1 <= |s| <= 100000)\n\nOutput:\nPrint YES if the sequence is valid, or NO otherwise.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      { orderIndex: 1, input: '({[]})\n', expectedOutput: 'YES\n', isSample: true },
      { orderIndex: 2, input: '([)]\n', expectedOutput: 'NO\n', isSample: true },
      { orderIndex: 3, input: ']\n', expectedOutput: 'NO\n', isSample: false },
      { orderIndex: 4, input: '(((()\n', expectedOutput: 'NO\n', isSample: false },
      { orderIndex: 5, input: '()[]{}{[()]}\n', expectedOutput: 'YES\n', isSample: false },
    ],
  },
  {
    slug: 'minimum-coins',
    title: 'Minimum Coins',
    description:
      'You have n distinct coin denominations and an unlimited supply of each coin. Find the minimum number of coins required to produce an exact sum of x, or print -1 if it is impossible.\n\nInput:\nLine 1: two integers n and x (1 <= n <= 100, 1 <= x <= 100000)\nLine 2: n distinct positive integers representing coin values\n\nOutput:\nPrint the minimum number of coins, or -1 if no combination sums to x.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      { orderIndex: 1, input: '3 11\n1 5 7\n', expectedOutput: '3\n', isSample: true },
      { orderIndex: 2, input: '2 7\n2 4\n', expectedOutput: '-1\n', isSample: false },
      { orderIndex: 3, input: '3 6\n1 3 4\n', expectedOutput: '2\n', isSample: false },
      { orderIndex: 4, input: '4 100\n3 7 100 50\n', expectedOutput: '1\n', isSample: false },
      { orderIndex: 5, input: '3 23\n2 5 7\n', expectedOutput: '4\n', isSample: false },
    ],
  },
  {
    slug: 'lower-bound-queries',
    title: 'First Element At Least X',
    description:
      'Given a sorted non-decreasing array of n integers and q queries, answer each query x by outputting the 0-based index of the first element greater than or equal to x, or -1 if every element is smaller than x.\n\nInput:\nLine 1: two integers n and q (1 <= n, q <= 100000)\nLine 2: n sorted space-separated integers\nNext q lines: one query integer x per line\n\nOutput:\nFor each query, print its 0-based index (or -1) on a separate line.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      {
        orderIndex: 1,
        input: '5 3\n1 3 3 7 10\n3\n4\n11\n',
        expectedOutput: '1\n3\n-1\n',
        isSample: true,
      },
      {
        orderIndex: 2,
        input: '6 4\n-10 -5 -5 -5 0 4\n-20\n-5\n1\n4\n',
        expectedOutput: '0\n1\n5\n5\n',
        isSample: false,
      },
      {
        orderIndex: 3,
        input: '1 3\n42\n41\n42\n43\n',
        expectedOutput: '0\n0\n-1\n',
        isSample: false,
      },
    ],
  },
  {
    slug: 'shortest-path-bfs',
    title: 'Shortest Path in Unweighted Graph',
    description:
      'Given an undirected unweighted graph with n vertices (numbered 1 to n) and m edges, compute the minimum number of edges on a path from vertex 1 to vertex n. Print -1 if vertex n is unreachable.\n\nInput:\nLine 1: two integers n and m (1 <= n <= 100000, 0 <= m <= 200000)\nNext m lines: two integers u and v describing an undirected edge\n\nOutput:\nPrint the shortest path length in edges, or -1 if no path exists.',
    timeLimitMs: 1000,
    memLimitMb: 256,
    testCases: [
      {
        orderIndex: 1,
        input: '5 5\n1 2\n1 3\n2 4\n3 4\n4 5\n',
        expectedOutput: '3\n',
        isSample: true,
      },
      {
        orderIndex: 2,
        input: '4 2\n1 2\n3 4\n',
        expectedOutput: '-1\n',
        isSample: false,
      },
      {
        orderIndex: 3,
        input: '6 7\n1 2\n2 3\n3 4\n4 5\n5 6\n1 4\n4 6\n',
        expectedOutput: '2\n',
        isSample: false,
      },
      {
        orderIndex: 4,
        input: '1 0\n',
        expectedOutput: '0\n',
        isSample: false,
      },
    ],
  },
];

async function main() {
  for (const problem of PROBLEMS) {
    const { testCases, ...problemData } = problem;

    await prisma.problem.upsert({
      where: { slug: problemData.slug },
      update: {},
      create: {
        ...problemData,
        testCases: {
          create: testCases,
        },
      },
    });

    console.log(`Seeded problem: ${problemData.slug}`);
  }
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });