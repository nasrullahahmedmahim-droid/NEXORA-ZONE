import { cp, mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
const runtimeRoot = resolve(root, 'public/vendor/coding-runtimes');
await mkdir(runtimeRoot, { recursive: true });
await cp(resolve(root, 'node_modules/pyodide'), resolve(runtimeRoot, 'pyodide'), { recursive: true, force: true });
const clangPackage = resolve(root, 'node_modules/@live-codes/clang-wasm');
await cp(resolve(clangPackage, 'assets'), resolve(runtimeRoot, 'clang'), { recursive: true, force: true });
await cp(resolve(clangPackage, 'THIRD-PARTY-NOTICES.md'), resolve(runtimeRoot, 'clang-THIRD-PARTY-NOTICES.md'), { force: true });
await cp(resolve(clangPackage, 'LICENSE'), resolve(runtimeRoot, 'clang-LICENSE'), { force: true });
await cp(resolve(root, 'node_modules/pyodide/package.json'), resolve(runtimeRoot, 'pyodide-package.json'), { force: true });
console.log('Copied version-pinned browser runtimes to public/vendor/coding-runtimes (not loaded by the app until Coding Lab runs code).');
