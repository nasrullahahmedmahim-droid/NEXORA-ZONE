import assert from 'node:assert/strict';
import { loadPyodide } from 'pyodide';
import { createCompiler } from '@live-codes/clang-wasm';

const checks = [];
const py = await loadPyodide();
const pyOut = [];
py.setStdout({ batched: (value) => pyOut.push(value) });
await py.runPythonAsync('print("Hello NEXORA")');
assert.equal(pyOut.join('').trim(), 'Hello NEXORA');
checks.push('Python: starter program => Hello NEXORA');
pyOut.length = 0;
await assert.rejects(py.runPythonAsync('print(10 / 0)'), (error) => String(error).includes('ZeroDivisionError'));
checks.push('Python: division by zero returns ZeroDivisionError');
await assert.rejects(py.runPythonAsync('if True print("bad")'), (error) => String(error).includes('SyntaxError'));
checks.push('Python: invalid syntax returns SyntaxError');
pyOut.length = 0;
py.setStdin({ stdin: (() => { const bytes = new TextEncoder().encode('19 23\n'); let i = 0; return () => i < bytes.length ? bytes[i++] : null; })(), autoEOF: true });
await py.runPythonAsync('a, b = map(int, input().split())\nprint(a + b)');
assert.equal(pyOut.join('').trim(), '42');
checks.push('Python: stdin + input() + stdout => 42');

const c = await createCompiler('c', { std: 'gnu11' });
const cSource = '#include <stdio.h>\nint sum(int *a, int n) { int s=0; for(int i=0;i<n;i++) s+=a[i]; return s; }\nint main(void) { int a[4], n=0; while(n<4 && scanf("%d", &a[n])==1) n++; printf("%d\\n", sum(a,n)); return 0; }';
const cResult = await c.run(cSource, '1 2 3 4\n');
assert.equal(cResult.exitCode, 0);
assert.equal(cResult.stdout.trim(), '10');
checks.push(`C11: scanf + array + pointer + function + loop => ${cResult.stdout.trim()}`);
const cBad = await c.run('int main( { return 0; }', '');
assert.ok(cBad.errors?.length);
checks.push('C11: malformed source returns compiler diagnostics');

const cpp = await createCompiler('cpp', { std: 'gnu++17' });
const cppSource = '#include <algorithm>\n#include <iostream>\n#include <map>\n#include <vector>\nint main(){ int n; std::cin>>n; std::vector<int> v(n); for(int &x:v) std::cin>>x; std::sort(v.begin(),v.end()); std::map<int,int> freq; for(int x:v) ++freq[x]; for(int x:v) std::cout<<x<<" "; std::cout<<"\\n"<<freq.rbegin()->first; }';
const cppResult = await cpp.run(cppSource, '5\n9 2 7 4 1\n');
assert.equal(cppResult.exitCode, 0);
assert.match(cppResult.stdout, /1 2 4 7 9/);
assert.match(cppResult.stdout, /9/);
checks.push(`C++17: vector + sort + map + cin/cout => ${cppResult.stdout.trim().replace(/\n/g,' | ')}`);

c.dispose(); cpp.dispose();
console.log(checks.join('\n'));
