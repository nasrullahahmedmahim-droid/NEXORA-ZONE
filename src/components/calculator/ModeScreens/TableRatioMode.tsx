import React, { useState } from 'react';

export const TableMode: React.FC = () => {
  const [expr, setExpr] = useState('x^2');
  const [start, setStart] = useState('0');
  const [end, setEnd] = useState('5');
  const [step, setStep] = useState('1');
  const [rows, setRows] = useState<Array<{ x: number; y: number | string }> | null>(null);
  const [error, setError] = useState('');

  const generate = () => {
    try {
      const s = parseFloat(start);
      const e = parseFloat(end);
      const st = parseFloat(step);
      if (isNaN(s) || isNaN(e) || isNaN(st) || st <= 0) throw new Error('Range Error');
      const data: Array<{ x: number; y: number | string }> = [];
      const sanitized = expr.replace(/\^/g, '**');
      for (let x = s; x <= e + 1e-10; x = Math.round((x + st) * 1e10) / 1e10) {
        let y: number | string;
        try {
          // eslint-disable-next-line no-new-func
          const fn = new Function('x', `"use strict"; return (${sanitized});`);
          const res = fn(x);
          y = typeof res === 'number' ? parseFloat(res.toPrecision(8)) : res;
        } catch {
          y = 'Error';
        }
        data.push({ x, y });
        if (data.length > 45) break;
      }
      setRows(data);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Generation error');
      setRows(null);
    }
  };

  const inp = (label: string, val: string, set: (v: string) => void) => (
    <div style={{ display: 'inline-flex', gap: '2px', alignItems: 'center', marginRight: '5px', fontSize: '8px' }}>
      <span>{label}</span>
      <input
        value={val}
        onChange={(e) => set(e.target.value)}
        style={{
          width: '40px',
          background: 'transparent',
          border: 'none',
          borderBottom: '1px solid rgba(26,42,26,0.5)',
          fontFamily: 'var(--font-display)',
          fontSize: '8px',
          color: 'var(--lcd-dark)',
          outline: 'none'
        }}
      />
    </div>
  );

  return (
    <div className="mode-screen">
      <div className="mode-header">TABLE OF FUNCTION f(x)</div>
      <div style={{ fontSize: '8px', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
        f(x)={' '}
        <input
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          style={{
            flex: 1,
            background: 'transparent',
            border: 'none',
            borderBottom: '1px solid rgba(26,42,26,0.5)',
            fontFamily: 'var(--font-display)',
            fontSize: '9px',
            color: 'var(--lcd-dark)',
            outline: 'none'
          }}
        />
      </div>
      <div style={{ marginBottom: '4px' }}>
        {inp('Start:', start, setStart)}
        {inp('End:', end, setEnd)}
        {inp('Step:', step, setStep)}
      </div>
      <button
        type="button"
        onClick={generate}
        style={{
          fontSize: '7px',
          padding: '2px 8px',
          background: 'rgba(26,42,26,0.2)',
          border: '1px solid rgba(26,42,26,0.5)',
          borderRadius: '2px',
          fontFamily: 'var(--font-display)',
          color: 'var(--lcd-dark)',
          cursor: 'pointer',
          fontWeight: 'bold',
          marginBottom: '4px'
        }}
      >
        GENERATE
      </button>
      {error && <div style={{ color: '#8a1a00', fontSize: '8px' }}>{error}</div>}
      {rows && (
        <div style={{ maxHeight: '44px', overflowY: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1px', fontSize: '8px' }}>
            <div style={{ fontWeight: 'bold', opacity: 0.7 }}>x</div>
            <div style={{ fontWeight: 'bold', opacity: 0.7, textAlign: 'right' }}>f(x)</div>
            {rows.map((r, i) => (
              <React.Fragment key={i}>
                <div>{r.x}</div>
                <div style={{ textAlign: 'right' }}>{r.y}</div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const RatioMode: React.FC = () => {
  const [vals, setVals] = useState<Record<string, string>>({ a: '1', b: '2', c: '3', d: '' });
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState('');

  const solve = () => {
    try {
      const entries = Object.entries(vals).map(([k, v]) => [k, v === '' ? null : parseFloat(v)] as [string, number | null]);
      const unknowns = entries.filter(([, v]) => v === null);
      if (unknowns.length !== 1) throw new Error('Exactly 1 unknown required');
      const known = Object.fromEntries(entries.filter(([, v]) => v !== null)) as Record<string, number>;
      const [uk] = unknowns[0];
      let r = 0;
      if (uk === 'a') r = (known.b * known.c) / known.d;
      if (uk === 'b') r = (known.a * known.d) / known.c;
      if (uk === 'c') r = (known.a * known.d) / known.b;
      if (uk === 'd') r = (known.b * known.c) / known.a;
      setResult(`${uk} = ${parseFloat(r.toPrecision(10))}`);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Ratio solver error');
      setResult(null);
    }
  };

  const inp = (label: string, field: string) => (
    <div style={{ display: 'inline-flex', gap: '2px', alignItems: 'center', marginRight: '6px', fontSize: '8px' }}>
      <span>{label}:</span>
      <input
        value={vals[field]}
        onChange={(e) => setVals({ ...vals, [field]: e.target.value })}
        placeholder="?"
        style={{
          width: '35px',
          background: 'transparent',
          border: 'none',
          borderBottom: '1px solid rgba(26,42,26,0.5)',
          fontFamily: 'var(--font-display)',
          fontSize: '9px',
          color: 'var(--lcd-dark)',
          outline: 'none',
          textAlign: 'center'
        }}
      />
    </div>
  );

  return (
    <div className="mode-screen">
      <div className="mode-header">RATIO SOLVER (a:b = c:d)</div>
      <div style={{ marginBottom: '6px' }}>
        {inp('a', 'a')}
        {inp('b', 'b')} = {inp('c', 'c')}
        {inp('d', 'd')}
      </div>
      <div style={{ fontSize: '8px', opacity: 0.6, marginBottom: '5px' }}>Leave 1 field empty (the target unknown)</div>
      <button
        type="button"
        onClick={solve}
        style={{
          fontSize: '7px',
          padding: '2px 10px',
          background: 'rgba(26,42,26,0.2)',
          border: '1px solid rgba(26,42,26,0.5)',
          borderRadius: '2px',
          fontFamily: 'var(--font-display)',
          color: 'var(--lcd-dark)',
          cursor: 'pointer',
          fontWeight: 'bold'
        }}
      >
        SOLVE
      </button>
      {error && <div style={{ color: '#8a1a00', fontSize: '8px', marginTop: '4px' }}>{error}</div>}
      {result && <div style={{ fontSize: '14px', fontWeight: 'bold', textAlign: 'right', marginTop: '4px' }}>{result}</div>}
    </div>
  );
};
