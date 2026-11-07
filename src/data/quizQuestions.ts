import { MCQQuestion } from '../types';

export const CSE_QUIZ_QUESTIONS: MCQQuestion[] = [
  // C Programming
  {
    id: 'c-q1',
    subject: 'C Programming',
    topic: 'Pointers',
    difficulty: 'medium',
    question: 'What is the value of *p after the following code executes?\nint a = 10, *p = &a; *p += 5;',
    options: ['10', '15', 'Address of a', 'Compilation Error'],
    correctOptionIndex: 1,
    explanation: '*p dereferences the pointer to access variable a directly. Thus, *p += 5 increments the value stored in a from 10 to 15.'
  },
  {
    id: 'c-q2',
    subject: 'C Programming',
    topic: 'Memory',
    difficulty: 'easy',
    question: 'Which function allocates memory and initializes all bytes to zero in C?',
    options: ['malloc()', 'calloc()', 'realloc()', 'free()'],
    correctOptionIndex: 1,
    explanation: 'calloc() allocates contiguous memory blocks and initializes all allocated bytes to zero, whereas malloc() leaves memory uninitialized (garbage values).'
  },
  // Data Structures
  {
    id: 'ds-q1',
    subject: 'Data Structures',
    topic: 'Trees',
    difficulty: 'medium',
    question: 'In an AVL tree, what is the maximum permissible difference between the heights of the left and right subtrees of any node?',
    options: ['0', '1', '2', 'Any constant value'],
    correctOptionIndex: 1,
    explanation: 'An AVL tree is a self-balancing binary search tree where the balance factor (height of left subtree - height of right subtree) for any node must be in the set {-1, 0, 1}.'
  },
  {
    id: 'ds-q2',
    subject: 'Data Structures',
    topic: 'Stacks',
    difficulty: 'easy',
    question: 'Which data structure is primarily used to evaluate arithmetic postfix expressions?',
    options: ['Queue', 'Stack', 'Linked List', 'Binary Heap'],
    correctOptionIndex: 1,
    explanation: 'A stack operates on Last-In First-Out (LIFO) discipline, which is optimal for operand evaluation and operator precedence in postfix notation.'
  },
  // Algorithms
  {
    id: 'algo-q1',
    subject: 'Algorithms',
    topic: 'Dynamic Programming',
    difficulty: 'medium',
    question: 'What is the time complexity of the standard 0/1 Knapsack dynamic programming solution with N items and maximum capacity W?',
    options: ['O(N log N)', 'O(N * W)', 'O(2^N)', 'O(W^2)'],
    correctOptionIndex: 1,
    explanation: 'The bottom-up DP table for 0/1 Knapsack fills an (N+1) x (W+1) matrix, giving pseudo-polynomial time complexity O(N * W).'
  },
  {
    id: 'algo-q2',
    subject: 'Algorithms',
    topic: 'Graph Algorithms',
    difficulty: 'hard',
    question: "Which of the following shortest path algorithms can detect negative-weight cycles in a directed graph?",
    options: ["Dijkstra's Algorithm", 'Bellman-Ford Algorithm', 'Floyd-Warshall without negative check', 'Prim Algorithm'],
    correctOptionIndex: 1,
    explanation: 'The Bellman-Ford algorithm relaxes all edges |V|-1 times. A subsequent |V|-th relaxation iteration that still shortens a distance proves the existence of a reachable negative-weight cycle.'
  },
  // Operating Systems
  {
    id: 'os-q1',
    subject: 'Operating Systems',
    topic: 'Deadlocks',
    difficulty: 'medium',
    question: 'Which condition is NOT one of Coffman’s four necessary conditions for deadlock to occur?',
    options: ['Mutual Exclusion', 'Hold and Wait', 'Preemption Allowed', 'Circular Wait'],
    correctOptionIndex: 2,
    explanation: 'Coffman deadlock conditions require "No Preemption" (resources cannot be forcibly taken). If preemption is allowed, deadlock cannot persist.'
  },
  {
    id: 'os-q2',
    subject: 'Operating Systems',
    topic: 'Memory',
    difficulty: 'medium',
    question: "Belady's anomaly refers to which unexpected phenomenon?",
    options: [
      'Page fault rate increases as the number of allocated page frames increases under FIFO',
      'Thrashing causes CPU utilization to drop to zero',
      'Segmentation causes internal fragmentation',
      'Deadlock occurs in round-robin scheduling'
    ],
    correctOptionIndex: 0,
    explanation: "Belady's anomaly demonstrates that in FIFO page replacement, allocating more physical page frames can paradoxically increase total page faults."
  },
  // Database Systems
  {
    id: 'db-q1',
    subject: 'Database Systems',
    topic: 'Normalization',
    difficulty: 'medium',
    question: 'A relation is in Boyce-Codd Normal Form (BCNF) if and only if for every non-trivial functional dependency X -> Y:',
    options: ['X is a superkey', 'Y is a prime attribute', 'X is a foreign key', 'Y is functionally dependent on the primary key'],
    correctOptionIndex: 0,
    explanation: 'BCNF is a stricter form of 3NF. It eliminates all redundancy based on functional dependencies by mandating that the determinant X must be a superkey.'
  },
  {
    id: 'db-q2',
    subject: 'Database Systems',
    topic: 'Transactions',
    difficulty: 'easy',
    question: 'Which ACID property guarantees that once a transaction has committed, its changes will persist even during system crashes?',
    options: ['Atomicity', 'Consistency', 'Isolation', 'Durability'],
    correctOptionIndex: 3,
    explanation: 'Durability ensures committed transaction effects are recorded to non-volatile storage (via write-ahead logs or checkpoints) and survive system failure.'
  },
  // Computer Networks
  {
    id: 'net-q1',
    subject: 'Computer Networks',
    topic: 'Transport Layer',
    difficulty: 'medium',
    question: 'In TCP congestion control, what happens immediately when a triple duplicate ACK is received (Fast Retransmit)?',
    options: [
      'Cwnd is reduced to 1 MSS and slow start begins',
      'Cwnd is halved, ssthresh is set to new cwnd, and Fast Recovery begins',
      'The connection is terminated',
      'Timeout timer is doubled'
    ],
    correctOptionIndex: 1,
    explanation: 'Triple duplicate ACKs indicate packet loss but continuing packet reception. TCP Fast Retransmit retransmits the missing segment and initiates Fast Recovery (halving cwnd instead of dropping to 1).'
  },
  // Discrete Mathematics
  {
    id: 'dm-q1',
    subject: 'Discrete Mathematics',
    topic: 'Logic',
    difficulty: 'easy',
    question: 'What is the logical contrapositive of the implication "If P, then Q"?',
    options: ['If Q, then P', 'If not P, then not Q', 'If not Q, then not P', 'P and not Q'],
    correctOptionIndex: 2,
    explanation: 'The contrapositive of P -> Q is ¬Q -> ¬P, which is logically equivalent to the original implication.'
  }
];
