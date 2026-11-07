import { Course } from '../types';

/**
 * DIU CSE Curriculum Reference Model
 * Note: NEXORA is an independent academic tool and is NOT officially affiliated with Daffodil International University.
 * Course outlines below are curated sample structures aligned with standard CSE syllabus guidelines.
 * Students can customize, add, import, and edit any course or topic.
 */

export const INITIAL_DIU_COURSES: Course[] = [
  {
    id: 'diu-cse-112',
    code: 'CSE 112',
    title: 'Computer Fundamentals & Structured Programming',
    credits: 3,
    semester: 'Semester 1',
    category: 'Core',
    description: 'Introduction to computer architecture, problem solving, flowcharts, C syntax, pointers, and memory management.',
    isEnrolled: true,
    chapters: [
      {
        id: 'c112-ch1',
        title: 'C Basics & Control Flow',
        topics: [
          { id: 'c112-t1', title: 'Data Types, Variables & Operators', completed: true, notes: 'Focus on bitwise and ternary operator precedence.' },
          { id: 'c112-t2', title: 'Conditional Statements (if-else, switch-case)', completed: true },
          { id: 'c112-t3', title: 'Loops (for, while, do-while) & Nested Patterns', completed: true },
          { id: 'c112-t4', title: 'Break, Continue & Scope Rules', completed: false }
        ]
      },
      {
        id: 'c112-ch2',
        title: 'Arrays, Strings & Pointers',
        topics: [
          { id: 'c112-t5', title: '1D & 2D Arrays in Memory', completed: false, notes: 'Row-major order indexing formulas.' },
          { id: 'c112-t6', title: 'String Manipulation & Standard Library Functions', completed: false },
          { id: 'c112-t7', title: 'Pointers, Dereferencing & Pointer Arithmetic', completed: false },
          { id: 'c112-t8', title: 'Pass-by-Value vs Pass-by-Reference', completed: false }
        ]
      },
      {
        id: 'c112-ch3',
        title: 'Structures, Unions & File I/O',
        topics: [
          { id: 'c112-t9', title: 'User-Defined Types: struct and typedef', completed: false },
          { id: 'c112-t10', title: 'Dynamic Memory Allocation (malloc, calloc, free)', completed: false },
          { id: 'c112-t11', title: 'File Handling: Sequential & Binary Files', completed: false }
        ]
      }
    ]
  },
  {
    id: 'diu-cse-122',
    code: 'CSE 122',
    title: 'Discrete Mathematics',
    credits: 3,
    semester: 'Semester 2',
    category: 'Mathematics',
    description: 'Set theory, propositional logic, proofs, recurrence relations, graph theory, and combinatorics for computation.',
    isEnrolled: true,
    chapters: [
      {
        id: 'c122-ch1',
        title: 'Propositional & Predicate Logic',
        topics: [
          { id: 'c122-t1', title: 'Truth Tables, Tautology & Logical Equivalences', completed: true },
          { id: 'c122-t2', title: 'Quantifiers, Rules of Inference & Proof Techniques', completed: false },
          { id: 'c122-t3', title: 'Mathematical Induction (Weak and Strong)', completed: false }
        ]
      },
      {
        id: 'c122-ch2',
        title: 'Relations, Functions & Combinatorics',
        topics: [
          { id: 'c122-t4', title: 'Equivalence Relations & Partial Orderings', completed: false },
          { id: 'c122-t5', title: 'Pigeonhole Principle & Permutations / Combinations', completed: false },
          { id: 'c122-t6', title: 'Recurrence Relations & Generating Functions', completed: false }
        ]
      },
      {
        id: 'c122-ch3',
        title: 'Graph Theory & Trees',
        topics: [
          { id: 'c122-t7', title: 'Eulerian & Hamiltonian Paths', completed: false },
          { id: 'c122-t8', title: 'Tree Traversals & Spanning Trees', completed: false }
        ]
      }
    ]
  },
  {
    id: 'diu-cse-212',
    code: 'CSE 212',
    title: 'Data Structures',
    credits: 3,
    semester: 'Semester 3',
    category: 'Core',
    description: 'Linear and non-linear data structures, time and space complexity, linked lists, stacks, queues, trees, and hashing.',
    isEnrolled: true,
    chapters: [
      {
        id: 'c212-ch1',
        title: 'Asymptotic Analysis & Linear Structures',
        topics: [
          { id: 'c212-t1', title: 'Big-O, Omega, and Theta Notations', completed: true },
          { id: 'c212-t2', title: 'Singly, Doubly, and Circular Linked Lists', completed: true, notes: 'Reviewed head insertion and pointer reversals.' },
          { id: 'c212-t3', title: 'Stack Implementation & Infix-to-Postfix Conversion', completed: false },
          { id: 'c212-t4', title: 'Circular Queues & Priority Queues', completed: false }
        ]
      },
      {
        id: 'c212-ch2',
        title: 'Trees & Balanced Search Trees',
        topics: [
          { id: 'c212-t5', title: 'Binary Search Trees (BST) Insertion and Deletion', completed: false },
          { id: 'c212-t6', title: 'AVL Tree Rotations and Height Balance', completed: false },
          { id: 'c212-t7', title: 'Binary Heaps and Heap Sort', completed: false }
        ]
      },
      {
        id: 'c212-ch3',
        title: 'Hashing & Disjoint Sets',
        topics: [
          { id: 'c212-t8', title: 'Collision Resolution (Chaining vs Open Addressing)', completed: false },
          { id: 'c212-t9', title: 'Disjoint Set Union (Union-Find with Path Compression)', completed: false }
        ]
      }
    ]
  },
  {
    id: 'diu-cse-223',
    code: 'CSE 223',
    title: 'Design and Analysis of Algorithms',
    credits: 3,
    semester: 'Semester 4',
    category: 'Core',
    description: 'Divide and conquer, greedy methods, dynamic programming, graph traversal, shortest paths, and NP-completeness.',
    isEnrolled: true,
    chapters: [
      {
        id: 'c223-ch1',
        title: 'Divide and Conquer & Greedy Strategies',
        topics: [
          { id: 'c223-t1', title: 'Master Theorem for Recurrence Relations', completed: true },
          { id: 'c223-t2', title: 'Merge Sort, Quick Sort and Randomized Analysis', completed: false },
          { id: 'c223-t3', title: 'Fractional Knapsack & Huffman Coding', completed: false }
        ]
      },
      {
        id: 'c223-ch2',
        title: 'Dynamic Programming (DP)',
        topics: [
          { id: 'c223-t4', title: '0/1 Knapsack & Subset Sum Problem', completed: false },
          { id: 'c223-t5', title: 'Longest Common Subsequence (LCS) and Edit Distance', completed: false },
          { id: 'c223-t6', title: 'Matrix Chain Multiplication', completed: false }
        ]
      },
      {
        id: 'c223-ch3',
        title: 'Graph Algorithms',
        topics: [
          { id: 'c223-t7', title: 'BFS, DFS & Topological Sort', completed: false },
          { id: 'c223-t8', title: "Dijkstra's & Bellman-Ford Shortest Path", completed: false },
          { id: 'c223-t9', title: "Kruskal's & Prim's Minimum Spanning Tree", completed: false }
        ]
      }
    ]
  },
  {
    id: 'diu-cse-313',
    code: 'CSE 313',
    title: 'Database Management Systems',
    credits: 3,
    semester: 'Semester 5',
    category: 'Core',
    description: 'Relational algebra, SQL, normalization, indexing, transaction processing, ACID properties, and concurrency control.',
    isEnrolled: false,
    chapters: [
      {
        id: 'c313-ch1',
        title: 'Relational Model & SQL',
        topics: [
          { id: 'c313-t1', title: 'Entity-Relationship (ER) & Enhanced ER Modeling', completed: false },
          { id: 'c313-t2', title: 'Complex SQL Queries, Subqueries & Joins', completed: false },
          { id: 'c313-t3', title: 'Relational Algebra & Relational Calculus', completed: false }
        ]
      },
      {
        id: 'c313-ch2',
        title: 'Normalization & Functional Dependencies',
        topics: [
          { id: 'c313-t4', title: '1NF, 2NF, 3NF, and Boyce-Codd Normal Form (BCNF)', completed: false },
          { id: 'c313-t5', title: 'Dependency Preservation & Lossless Decomposition', completed: false }
        ]
      },
      {
        id: 'c313-ch3',
        title: 'Transactions & Indexing',
        topics: [
          { id: 'c313-t6', title: 'ACID Properties and Serializability', completed: false },
          { id: 'c313-t7', title: 'B-Trees and B+ Trees Indexing Structures', completed: false }
        ]
      }
    ]
  },
  {
    id: 'diu-cse-322',
    code: 'CSE 322',
    title: 'Operating Systems',
    credits: 3,
    semester: 'Semester 6',
    category: 'Core',
    description: 'Process scheduling, threads, concurrency, deadlocks, memory management, virtual memory, and file systems.',
    isEnrolled: false,
    chapters: [
      {
        id: 'c322-ch1',
        title: 'Processes & CPU Scheduling',
        topics: [
          { id: 'c322-t1', title: 'Process Control Block (PCB) & Context Switching', completed: false },
          { id: 'c322-t2', title: 'CPU Scheduling: FCFS, SJF, Round Robin, Priority', completed: false }
        ]
      },
      {
        id: 'c322-ch2',
        title: 'Synchronization & Deadlocks',
        topics: [
          { id: 'c322-t3', title: 'Critical Section Problem, Mutex & Semaphores', completed: false },
          { id: 'c322-t4', title: "Banker's Algorithm & Deadlock Avoidance", completed: false }
        ]
      },
      {
        id: 'c322-ch3',
        title: 'Memory Management',
        topics: [
          { id: 'c322-t5', title: 'Paging, Segmentation, and Multi-level Page Tables', completed: false },
          { id: 'c322-t6', title: 'Page Replacement Algorithms (FIFO, LRU, Optimal)', completed: false }
        ]
      }
    ]
  }
];
