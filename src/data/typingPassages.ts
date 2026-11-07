export interface TypingPassage {
  id: string;
  title: string;
  category: 'Algorithms' | 'Systems' | 'Web' | 'Theory' | 'C Code';
  difficulty: 'easy' | 'medium' | 'hard';
  text: string;
}

export const TYPING_PASSAGES: TypingPassage[] = [
  {
    id: 'pass-1',
    title: 'Dijkstra and Graph Traversal',
    category: 'Algorithms',
    difficulty: 'easy',
    text: 'A graph is a non-linear data structure consisting of vertices and edges. Dijkstra algorithm finds the shortest path between nodes in a graph with non-negative edge weights using a greedy min-priority queue.'
  },
  {
    id: 'pass-2',
    title: 'Operating System Kernel & Memory',
    category: 'Systems',
    difficulty: 'medium',
    text: 'The operating system kernel serves as the core interface between the hardware and user applications. Virtual memory decouples physical address space from logical memory, relying on page tables and translation lookaside buffers.'
  },
  {
    id: 'pass-3',
    title: 'Quicksort Partitioning in C',
    category: 'C Code',
    difficulty: 'hard',
    text: 'int partition(int arr[], int low, int high) { int pivot = arr[high]; int i = low - 1; for (int j = low; j < high; j++) { if (arr[j] < pivot) { i++; swap(&arr[i], &arr[j]); } } swap(&arr[i + 1], &arr[high]); return i + 1; }'
  },
  {
    id: 'pass-4',
    title: 'Database Transactions & ACID',
    category: 'Theory',
    difficulty: 'medium',
    text: 'Relational database systems enforce atomicity, consistency, isolation, and durability to guarantee validity despite network failures or hardware crashes. Concurrency control uses two-phase locking protocols.'
  },
  {
    id: 'pass-5',
    title: 'Binary Search Tree Invariants',
    category: 'Algorithms',
    difficulty: 'easy',
    text: 'For any given node in a binary search tree, all keys stored in its left subtree are strictly smaller than the node key, and all keys in its right subtree are strictly greater. Inorder traversal yields sorted order.'
  }
];
