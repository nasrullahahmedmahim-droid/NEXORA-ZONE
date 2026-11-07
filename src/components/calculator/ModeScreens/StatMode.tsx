import React, { useState } from 'react';
import {
  stat1Var,
  stat2Var,
  type Stat1VarResult,
  type Stat2VarResult
} from '../../../services/calculator/modes/statistics';

export const StatMode: React.FC = () => {
  const [mode, setMode] = useState<'1VAR' | '2VAR'>('1VAR');
  const [xData, setXData] = useState('1,2,3,4,5');
  const [yData, setYData] = useState('2,4,6,8,10');
  const [result, setResult] = useState<
    | { type: '1VAR'; data: Stat1VarResult }
    | { type: '2VAR'; x: Stat1VarResult; y: Stat1VarResult; reg: Stat2VarResult }
    | null
  >(null);
  const [error, setError] = useState('');

  const parseData = (s: string) =>
    s
      .split(',')
      .map((v) => {
        const n = parseFloat(v.trim());
        if (isNaN(n)) throw new Error('Data Error');
        return n;
      });

  const calculate = () => {
    try {
      const xs = parseData(xData);
      if (mode === '1VAR') {
        const d = stat1Var(xs);
        if (!d) throw new Error('No data provided');
        setResult({ type: '1VAR', data: d });
      } else {
        const ys = parseData(yData);
        if (xs.length !== ys.length) throw new Error('Data length mismatch');
        const s1 = stat1Var(xs);
        const s2 = stat1Var(ys);
        if (!s1 || !s2) throw new Error('No data');
        const s2v = stat2Var(xs, ys);
        setResult({ type: '2VAR', x: s1, y: s2, reg: s2v });
      }
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Stat error');
      setResult(null);
    }
  };

  const fmtN = (v: number) =>
    typeof v === 'number' ? parseFloat(v.toPrecision(8)).toString() : String(v);

  return (
    <div className="mode-screen">
      <div className="mode-header">STATISTICS & REGRESSION</div>
      <div style={{ display: 'flex', gap: '6px', marginBottom: '4px' }}>
        {(['1VAR', '2VAR'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            style={{
              fontSize: '7px',
              padding: '2px 6px',
              background: mode === m ? 'rgba(26,42,26,0.25)' : 'transparent',
              border: '1px solid rgba(26,42,26,0.4)',
              borderRadius: '2px',
              fontFamily: 'var(--font-display)',
              color: 'var(--lcd-dark)',
              cursor: 'pointer'
            }}
          >
            {m}
          </button>
        ))}
      </div>
      <div style={{ fontSize: '8px', marginBottom: '3px' }}>
        X (comma-sep):{' '}
        <input
          value={xData}
          onChange={(e) => setXData(e.target.value)}
          style={{
            background: 'transparent',
            border: 'none',
            borderBottom: '1px solid rgba(26,42,26,0.5)',
            fontFamily: 'var(--font-display)',
            fontSize: '8px',
            color: 'var(--lcd-dark)',
            width: '120px',
            outline: 'none'
          }}
        />
      </div>
      {mode === '2VAR' && (
        <div style={{ fontSize: '8px', marginBottom: '3px' }}>
          Y (comma-sep):{' '}
          <input
            value={yData}
            onChange={(e) => setYData(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              borderBottom: '1px solid rgba(26,42,26,0.5)',
              fontFamily: 'var(--font-display)',
              fontSize: '8px',
              color: 'var(--lcd-dark)',
              width: '120px',
              outline: 'none'
            }}
          />
        </div>
      )}
      <button
        type="button"
        onClick={calculate}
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
          marginBottom: '5px'
        }}
      >
        CALCULATE
      </button>
      {error && <div style={{ color: '#8a1a00', fontSize: '8px' }}>{error}</div>}
      {result && result.type === '1VAR' && (
        <div className="stat-table">
          {[
            ['n', result.data.n],
            ['Σx', result.data.sum],
            ['Σx²', result.data.sumSq],
            ['x̄ (mean)', fmtN(result.data.mean)],
            ['σx', fmtN(result.data.σx)],
            ['sx', fmtN(result.data.sx)],
            ['min', result.data.min],
            ['Q1', result.data.Q1],
            ['Med', fmtN(result.data.median)],
            ['Q3', result.data.Q3],
            ['max', result.data.max]
          ].map(([k, v]) => (
            <div key={k} className="stat-row">
              <span>{k}</span>
              <span>{v}</span>
            </div>
          ))}
        </div>
      )}
      {result && result.type === '2VAR' && (
        <div className="stat-table">
          {[
            ['n', result.reg.n],
            ['x̄', fmtN(result.reg.meanX)],
            ['ȳ', fmtN(result.reg.meanY)],
            ['a (intercept)', fmtN(result.reg.a)],
            ['b (slope)', fmtN(result.reg.b)],
            ['r (correlation)', fmtN(result.reg.r)],
            ['r²', fmtN(result.reg.r2)]
          ].map(([k, v]) => (
            <div key={k} className="stat-row">
              <span>{k}</span>
              <span>{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
