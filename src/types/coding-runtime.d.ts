declare module '@live-codes/clang-wasm' {
  export function createCompiler(language: 'c' | 'cpp', options?: Record<string, unknown>): Promise<{
    run(source: string, stdin?: string, options?: Record<string, unknown>): Promise<{
      errors?: string[] | string; stdout?: string; stderr?: string; exitCode?: number | null; compileMs?: number; runMs?: number | null;
    }>;
    dispose(): void;
  }>;
}
