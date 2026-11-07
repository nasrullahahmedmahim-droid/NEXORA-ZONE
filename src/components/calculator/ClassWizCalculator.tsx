import React, { useState, useEffect, useCallback, useReducer } from 'react';
import './calculator.css';

import { Keyboard } from './Keyboard';
import { MenuScreen } from './MenuScreen';
import { ComplexMode } from './ModeScreens/ComplexMode';
import { BaseNMode } from './ModeScreens/BaseNMode';
import { MatrixMode } from './ModeScreens/MatrixMode';
import { VectorMode } from './ModeScreens/VectorMode';
import { StatMode } from './ModeScreens/StatMode';
import { DistributionMode } from './ModeScreens/DistributionMode';
import { EquationMode } from './ModeScreens/EquationMode';
import { SpreadsheetMode } from './ModeScreens/SpreadsheetMode';
import { TableMode, RatioMode } from './ModeScreens/TableRatioMode';
import { EngineerConvert } from './ExtraConversion/EngineerConvert';
import { ConstantsPanel } from './ExtraConversion/ConstantsPanel';

import {
  evaluate,
  formatResult,
  toFraction,
  setAns,
  getAns,
  getPreAns,
  setAngleMode as engineSetAngleMode,
  mPlus,
  mMinus,
  mRecall,
  mClear,
  ranNum,
  ranInt,
  factorize,
  integrate,
  derivative,
  summation,
  type AngleMode,
  type FractionResult,
  VARS,
  type VarName
} from '../../services/calculator/calculatorEngine';
import type { KeyDef } from './keyLayout';
import { Calculator as CalcIcon, Sparkles, BookOpen, Layers, CheckCircle2, RotateCcw } from 'lucide-react';

const initVars = (): Record<string, number> => Object.fromEntries(VARS.map((v) => [v, 0]));

interface CalculatorState {
  input: string;
  result: string;
  error: string;
  fracVal: FractionResult | null;
  fracMode: boolean;
  justEvaled: boolean;
  history: Array<{ expr: string; result: string }>;
  vars: Record<string, number>;
  hasM: boolean;
  isShift: boolean;
  isAlpha: boolean;
  isHyp: boolean;
  angleMode: AngleMode;
  dispFormat: string;
  mode: string;
  showMenu: boolean;
  showConv: boolean;
  showConst: boolean;
  showSto: boolean;
  showRcl: boolean;
  showSolve: boolean;
  showIntegral: boolean;
  showDeriv: boolean;
  showSigma: boolean;
  showSetup: boolean;
}

type Action =
  | { type: 'APPEND'; v: string }
  | { type: 'SET_INPUT'; v: string }
  | { type: 'DEL' }
  | { type: 'CLR' }
  | { type: 'CLR_ALL' }
  | { type: 'SET_RESULT'; v: string; frac?: FractionResult | null; expr?: string }
  | { type: 'SET_ERROR'; v: string }
  | { type: 'FRAC_TOGGLE' }
  | { type: 'SET_SHIFT'; v: boolean }
  | { type: 'SET_ALPHA'; v: boolean }
  | { type: 'SET_HYP'; v: boolean }
  | { type: 'CLR_MODS' }
  | { type: 'SET_ANGLE'; v: AngleMode }
  | { type: 'SET_FORMAT'; v: string }
  | { type: 'SET_MODE'; v: string }
  | { type: 'SET_VAR'; name: string; val: number }
  | { type: 'SET_HAS_M'; v: boolean }
  | { type: 'TOGGLE'; key: keyof CalculatorState }
  | { type: 'SET'; key: keyof CalculatorState; val: any };

const initialState: CalculatorState = {
  input: '',
  result: '',
  error: '',
  fracVal: null,
  fracMode: false,
  justEvaled: false,
  history: [],
  vars: initVars(),
  hasM: false,
  isShift: false,
  isAlpha: false,
  isHyp: false,
  angleMode: 'DEG',
  dispFormat: 'NORM',
  mode: 'CALC',
  showMenu: false,
  showConv: false,
  showConst: false,
  showSto: false,
  showRcl: false,
  showSolve: false,
  showIntegral: false,
  showDeriv: false,
  showSigma: false,
  showSetup: false
};

function reducer(state: CalculatorState, action: Action): CalculatorState {
  switch (action.type) {
    case 'APPEND': {
      const fresh = state.justEvaled && /^[\d.]/.test(action.v);
      return {
        ...state,
        input: fresh ? action.v : state.input + action.v,
        result: fresh ? '' : state.result,
        error: '',
        justEvaled: false
      };
    }
    case 'SET_INPUT':
      return { ...state, input: action.v, error: '', justEvaled: false };
    case 'DEL':
      return { ...state, input: state.input.slice(0, -1), error: '', justEvaled: false };
    case 'CLR':
      return { ...state, input: '', result: '', error: '', fracVal: null, fracMode: false, justEvaled: false };
    case 'CLR_ALL':
      return {
        ...state,
        input: '',
        result: '',
        error: '',
        fracVal: null,
        fracMode: false,
        justEvaled: false,
        history: [],
        hasM: false,
        vars: initVars()
      };
    case 'SET_RESULT':
      return {
        ...state,
        result: action.v,
        error: '',
        fracVal: action.frac || null,
        fracMode: false,
        justEvaled: true,
        history: [...state.history.slice(-49), { expr: action.expr || state.input, result: action.v }]
      };
    case 'SET_ERROR':
      return { ...state, error: action.v, result: '', justEvaled: false };
    case 'FRAC_TOGGLE':
      return { ...state, fracMode: !state.fracMode };
    case 'SET_SHIFT':
      return { ...state, isShift: action.v, isAlpha: false };
    case 'SET_ALPHA':
      return { ...state, isAlpha: action.v, isShift: false };
    case 'SET_HYP':
      return { ...state, isHyp: action.v };
    case 'CLR_MODS':
      return { ...state, isShift: false, isAlpha: false };
    case 'SET_ANGLE':
      return { ...state, angleMode: action.v };
    case 'SET_FORMAT':
      return { ...state, dispFormat: action.v };
    case 'SET_MODE':
      return { ...state, mode: action.v, showMenu: false, input: '', result: '', error: '', fracVal: null };
    case 'SET_VAR':
      return {
        ...state,
        vars: { ...state.vars, [action.name]: action.val },
        hasM: action.name === 'M' ? true : state.hasM
      };
    case 'SET_HAS_M':
      return { ...state, hasM: action.v };
    case 'TOGGLE':
      return { ...state, [action.key]: !state[action.key] };
    case 'SET':
      return { ...state, [action.key]: action.val };
    default:
      return state;
  }
}

function applyFormat(val: number, fmt: string): string {
  if (typeof val !== 'number') return String(val);
  if (!isFinite(val)) return val > 0 ? '∞' : '-∞';
  if (isNaN(val)) return 'Math Error';
  if (fmt.startsWith('FIX')) return val.toFixed(parseInt(fmt.split(' ')[1], 10) || 2);
  if (fmt.startsWith('SCI')) return val.toExponential(parseInt(fmt.split(' ')[1], 10) || 2);
  return formatResult(val);
}

// Dialog components
function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div
      className="conv-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: '#1c1c1f',
          border: '1px solid #3a3a42',
          borderRadius: '12px',
          padding: '16px',
          width: '300px',
          maxHeight: '80vh',
          overflowY: 'auto',
          boxShadow: '0 0 50px rgba(0,0,0,0.95)'
        }}
      >
        {children}
      </div>
    </div>
  );
}

const dlgTitle = (text: string, color = '#a0a8c0') => (
  <div
    style={{
      fontFamily: 'var(--font-brand)',
      fontSize: '11px',
      color,
      marginBottom: '10px',
      letterSpacing: '1px',
      textAlign: 'center',
      fontWeight: 'bold'
    }}
  >
    {text}
  </div>
);

const dlgInput = (value: string, onChange: (v: string) => void, placeholder = '') => (
  <input
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    style={{
      width: '100%',
      background: '#2a2a30',
      border: '1px solid #3a3a42',
      borderRadius: '4px',
      color: '#e0e0e0',
      fontFamily: 'var(--font-display)',
      fontSize: '11px',
      padding: '5px 8px',
      outline: 'none',
      marginBottom: '8px'
    }}
  />
);

const dlgBtn = (text: string, onClick: () => void, bg = '#1a4a8a') => (
  <button
    type="button"
    onClick={onClick}
    style={{
      width: '100%',
      padding: '7px',
      background: bg,
      color: 'white',
      border: 'none',
      borderRadius: '4px',
      fontFamily: 'var(--font-label)',
      fontSize: '11px',
      fontWeight: 'bold',
      cursor: 'pointer',
      letterSpacing: '1px',
      marginBottom: '6px'
    }}
  >
    {text}
  </button>
);

function StoDialog({
  currentValue,
  vars,
  onStore,
  onClose
}: {
  currentValue: string;
  vars: Record<string, number>;
  onStore: (name: string, val: number) => void;
  onClose: () => void;
}) {
  const val = parseFloat(currentValue) || 0;
  return (
    <Overlay onClose={onClose}>
      {dlgTitle('STORE VARIABLE (STO)', '#f0c030')}
      <div style={{ fontSize: '10px', color: '#c0c0c0', marginBottom: '8px', textAlign: 'center' }}>
        Store value: <span style={{ color: '#5adf5a', fontWeight: 'bold' }}>{val}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginBottom: '10px' }}>
        {VARS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => {
              onStore(v, val);
              onClose();
            }}
            style={{
              padding: '6px',
              background: '#2a2a30',
              border: '1px solid #3a3a40',
              borderRadius: '4px',
              color: '#f0c030',
              fontFamily: 'var(--font-label)',
              fontSize: '12px',
              fontWeight: 'bold',
              cursor: 'pointer'
            }}
          >
            {v}
            <div style={{ fontSize: '7px', color: '#888', fontWeight: 'normal' }}>
              {vars[v] !== 0 ? parseFloat(String(vars[v])).toPrecision(3) : '0'}
            </div>
          </button>
        ))}
      </div>
      {dlgBtn('CANCEL', onClose, '#3a3a40')}
    </Overlay>
  );
}

function RclDialog({
  vars,
  onRecall,
  onClose
}: {
  vars: Record<string, number>;
  onRecall: (name: string, val: number) => void;
  onClose: () => void;
}) {
  return (
    <Overlay onClose={onClose}>
      {dlgTitle('RECALL VARIABLE (RCL)', '#5a8fd0')}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginBottom: '10px' }}>
        {VARS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => {
              onRecall(v, vars[v]);
              onClose();
            }}
            style={{
              padding: '6px',
              background: '#2a2a30',
              border: '1px solid #3a3a40',
              borderRadius: '4px',
              color: '#5a8fd0',
              fontFamily: 'var(--font-label)',
              fontSize: '12px',
              fontWeight: 'bold',
              cursor: 'pointer'
            }}
          >
            {v}
            <div style={{ fontSize: '7px', color: '#888', fontWeight: 'normal' }}>
              {parseFloat(String(vars[v])).toPrecision(4)}
            </div>
          </button>
        ))}
      </div>
      {dlgBtn('CANCEL', onClose, '#3a3a40')}
    </Overlay>
  );
}

function SolveDialog({
  expr,
  vars,
  onResult,
  onClose
}: {
  expr: string;
  vars: Record<string, number>;
  onResult: (val: number, vname: string) => void;
  onClose: () => void;
}) {
  const [equation, setEquation] = useState(expr || 'x^2 - 4');
  const [varName, setVarName] = useState('x');
  const [guess, setGuess] = useState(String(vars.x || 1));
  const [err, setErr] = useState('');

  const solve = () => {
    try {
      const sanitized = equation.replace(/=/g, '-(') + (equation.includes('=') ? ')' : '');
      const fn = (v: number) => {
        try {
          return evaluate(sanitized.replace(new RegExp(`\\b${varName}\\b`, 'g'), `(${v})`));
        } catch {
          return NaN;
        }
      };

      let x0 = parseFloat(guess) || 1;
      let x1 = x0 + 0.01;
      for (let i = 0; i < 80; i++) {
        const f0 = fn(x0);
        const f1 = fn(x1);
        if (Math.abs(f1) < 1e-10) {
          x0 = x1;
          break;
        }
        if (Math.abs(f1 - f0) < 1e-14) break;
        const x2 = x1 - (f1 * (x1 - x0)) / (f1 - f0);
        x0 = x1;
        x1 = x2;
      }
      if (isNaN(x1) || !isFinite(x1)) throw new Error('Could not find solution');
      onResult(parseFloat(x1.toPrecision(10)), varName);
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Solve error');
    }
  };

  return (
    <Overlay onClose={onClose}>
      {dlgTitle('SOLVE f(x) = 0', '#f0c030')}
      <div style={{ fontSize: '9px', color: '#888', marginBottom: '3px' }}>Equation (= 0 implied if omitted):</div>
      {dlgInput(equation, setEquation, 'e.g. x^2 - 4')}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Variable:</div>
          {dlgInput(varName, setVarName, 'x')}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Initial guess:</div>
          {dlgInput(guess, setGuess, '1')}
        </div>
      </div>
      {err && <div style={{ color: '#e03030', fontSize: '9px', marginBottom: '6px' }}>{err}</div>}
      {dlgBtn('SOLVE EQUATION', solve, '#1a4a8a')}
      {dlgBtn('CANCEL', onClose, '#3a3a40')}
    </Overlay>
  );
}

function IntegralDialog({
  onResult,
  onClose
}: {
  onResult: (v: number) => void;
  onClose: () => void;
}) {
  const [fnStr, setFnStr] = useState('x^2');
  const [lower, setLower] = useState('0');
  const [upper, setUpper] = useState('1');
  const [err, setErr] = useState('');

  const compute = () => {
    try {
      const a = parseFloat(lower);
      const b = parseFloat(upper);
      if (isNaN(a) || isNaN(b)) throw new Error('Invalid bounds');
      const fn = (x: number) => {
        return evaluate(fnStr.replace(/\bx\b/g, `(${x})`));
      };
      const res = integrate(fn, a, b);
      if (isNaN(res) || !isFinite(res)) throw new Error('Math Error');
      onResult(parseFloat(res.toPrecision(10)));
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Integration error');
    }
  };

  return (
    <Overlay onClose={onClose}>
      {dlgTitle('NUMERICAL INTEGRATION ∫ f(x) dx', '#5a8fd0')}
      <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Integrand f(x):</div>
      {dlgInput(fnStr, setFnStr, 'e.g. x^2, sin(x)')}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Lower bound a:</div>
          {dlgInput(lower, setLower, '0')}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Upper bound b:</div>
          {dlgInput(upper, setUpper, '1')}
        </div>
      </div>
      {err && <div style={{ color: '#e03030', fontSize: '9px', marginBottom: '6px' }}>{err}</div>}
      {dlgBtn('INTEGRATE (Gauss-Kronrod)', compute, '#1a4a8a')}
      {dlgBtn('CANCEL', onClose, '#3a3a40')}
    </Overlay>
  );
}

function DerivDialog({
  onResult,
  onClose
}: {
  onResult: (v: number) => void;
  onClose: () => void;
}) {
  const [fnStr, setFnStr] = useState('x^3');
  const [pt, setPt] = useState('2');
  const [err, setErr] = useState('');

  const compute = () => {
    try {
      const x = parseFloat(pt);
      if (isNaN(x)) throw new Error('Invalid evaluation point');
      const fn = (v: number) => evaluate(fnStr.replace(/\bx\b/g, `(${v})`));
      const res = derivative(fn, x);
      if (isNaN(res) || !isFinite(res)) throw new Error('Math Error');
      onResult(parseFloat(res.toPrecision(10)));
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Derivative error');
    }
  };

  return (
    <Overlay onClose={onClose}>
      {dlgTitle('NUMERICAL DERIVATIVE d/dx', '#5a8fd0')}
      <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Function f(x):</div>
      {dlgInput(fnStr, setFnStr, 'e.g. x^3, cos(x)')}
      <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Evaluation point x:</div>
      {dlgInput(pt, setPt, 'e.g. 2')}
      {err && <div style={{ color: '#e03030', fontSize: '9px', marginBottom: '6px' }}>{err}</div>}
      {dlgBtn('CALCULATE DERIVATIVE', compute, '#1a4a8a')}
      {dlgBtn('CANCEL', onClose, '#3a3a40')}
    </Overlay>
  );
}

function SigmaDialog({
  onResult,
  onClose
}: {
  onResult: (v: number) => void;
  onClose: () => void;
}) {
  const [fnStr, setFnStr] = useState('x');
  const [start, setStart] = useState('1');
  const [end, setEnd] = useState('10');
  const [err, setErr] = useState('');

  const compute = () => {
    try {
      const s = parseInt(start, 10);
      const e = parseInt(end, 10);
      if (isNaN(s) || isNaN(e) || e < s || e - s > 10000) throw new Error('Range Error (max 10,000 steps)');
      const fn = (x: number) => evaluate(fnStr.replace(/\bx\b/g, `(${x})`));
      const res = summation(fn, s, e);
      onResult(res);
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Summation error');
    }
  };

  return (
    <Overlay onClose={onClose}>
      {dlgTitle('SUMMATION ∑ f(x)', '#5a8fd0')}
      <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Term expression f(x):</div>
      {dlgInput(fnStr, setFnStr, 'e.g. x, x^2')}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>Start index:</div>
          {dlgInput(start, setStart, '1')}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '8px', color: '#888', marginBottom: '2px' }}>End index:</div>
          {dlgInput(end, setEnd, '10')}
        </div>
      </div>
      {err && <div style={{ color: '#e03030', fontSize: '9px', marginBottom: '6px' }}>{err}</div>}
      {dlgBtn('CALCULATE SUM', compute, '#1a4a8a')}
      {dlgBtn('CANCEL', onClose, '#3a3a40')}
    </Overlay>
  );
}

function SetupPanel({
  dispFormat,
  onFormat,
  onClose
}: {
  dispFormat: string;
  onFormat: (f: string) => void;
  onClose: () => void;
}) {
  return (
    <Overlay onClose={onClose}>
      {dlgTitle('CALCULATOR SETUP', '#a0a8c0')}
      <div style={{ fontSize: '9px', color: '#888', marginBottom: '4px' }}>Display Output Format:</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '10px' }}>
        {[
          ['NORM', 'Normal (Dynamic 10 sig figs)'],
          ['FIX 2', 'Fix 2 Decimal Places'],
          ['FIX 4', 'Fix 4 Decimal Places'],
          ['SCI 3', 'Scientific (3 sig figs)'],
          ['SCI 6', 'Scientific (6 sig figs)']
        ].map(([f, label]) => (
          <button
            key={f}
            type="button"
            onClick={() => onFormat(f)}
            style={{
              padding: '6px',
              background: dispFormat === f ? '#1a4a8a' : '#2a2a30',
              border: '1px solid ' + (dispFormat === f ? '#5a8fd0' : '#3a3a40'),
              borderRadius: '4px',
              color: 'white',
              fontFamily: 'var(--font-label)',
              fontSize: '11px',
              cursor: 'pointer',
              textAlign: 'left'
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {dlgBtn('CLOSE', onClose, '#3a3a40')}
    </Overlay>
  );
}

function HistoryPanel({
  history,
  onSelect,
  onClose
}: {
  history: Array<{ expr: string; result: string }>;
  onSelect: (expr: string, res: string) => void;
  onClose: () => void;
}) {
  return (
    <Overlay onClose={onClose}>
      {dlgTitle('CALCULATION HISTORY', '#5a8fd0')}
      {history.length === 0 ? (
        <div style={{ fontSize: '10px', color: '#888', textAlign: 'center', padding: '12px' }}>
          No previous calculations in history
        </div>
      ) : (
        <div style={{ maxHeight: '240px', overflowY: 'auto', marginBottom: '10px' }}>
          {[...history].reverse().map((h, i) => (
            <div
              key={i}
              onClick={() => {
                onSelect(h.expr, h.result);
                onClose();
              }}
              style={{
                padding: '6px 8px',
                borderBottom: '1px solid #2a2a30',
                cursor: 'pointer',
                borderRadius: '4px'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '9px', color: '#a0a0a8' }}>{h.expr}</div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '12px', color: '#5adf5a', textAlign: 'right' }}>
                = {h.result}
              </div>
            </div>
          ))}
        </div>
      )}
      {dlgBtn('CLOSE', onClose, '#3a3a40')}
    </Overlay>
  );
}

export const ClassWizCalculator: React.FC = () => {
  const [st, dispatch] = useReducer(reducer, initialState);
  const [showHistory, setShowHistory] = useState(false);

  // Sync engine angle mode
  useEffect(() => {
    engineSetAngleMode(st.angleMode);
  }, [st.angleMode]);

  const handleKeyPress = useCallback(
    (action: string, keyDef: KeyDef) => {
      // Clear modifier flags for non-modifier keys
      if (action !== 'SHIFT' && action !== 'ALPHA') {
        dispatch({ type: 'CLR_MODS' });
      }

      switch (action) {
        case 'SHIFT':
          dispatch({ type: 'SET_SHIFT', v: !st.isShift });
          break;
        case 'ALPHA':
          dispatch({ type: 'SET_ALPHA', v: !st.isAlpha });
          break;
        case 'ON':
          dispatch({ type: 'CLR' });
          break;
        case 'CLR':
          dispatch({ type: 'CLR' });
          break;
        case 'CLRALL':
          dispatch({ type: 'CLR_ALL' });
          break;
        case 'DEL':
          dispatch({ type: 'DEL' });
          break;
        case 'MENU':
          dispatch({ type: 'TOGGLE', key: 'showMenu' });
          break;
        case 'SETUP':
          dispatch({ type: 'SET', key: 'showSetup', val: true });
          break;
        case 'SD':
          dispatch({ type: 'FRAC_TOGGLE' });
          break;
        case 'CONVPLUS':
          dispatch({ type: 'SET', key: 'showConv', val: true });
          break;
        case 'CONST':
          dispatch({ type: 'SET', key: 'showConst', val: true });
          break;
        case 'STO':
          dispatch({ type: 'SET', key: 'showSto', val: true });
          break;
        case 'RCL':
          dispatch({ type: 'SET', key: 'showRcl', val: true });
          break;
        case 'SOLVE':
          dispatch({ type: 'SET', key: 'showSolve', val: true });
          break;
        case 'INTEGRAL':
          dispatch({ type: 'SET', key: 'showIntegral', val: true });
          break;
        case 'DERIV':
          dispatch({ type: 'SET', key: 'showDeriv', val: true });
          break;
        case 'SIGMA':
          dispatch({ type: 'SET', key: 'showSigma', val: true });
          break;
        case 'HISTORY':
          setShowHistory(true);
          break;

        // Modes from keyboard
        case 'MODE_MATRIX':
          dispatch({ type: 'SET_MODE', v: 'MATRIX' });
          break;
        case 'MODE_VECTOR':
          dispatch({ type: 'SET_MODE', v: 'VECTOR' });
          break;
        case 'MODE_STAT':
          dispatch({ type: 'SET_MODE', v: 'STAT' });
          break;
        case 'MODE_CMPLX':
          dispatch({ type: 'SET_MODE', v: 'CMPLX' });
          break;
        case 'MODE_DIST':
          dispatch({ type: 'SET_MODE', v: 'DIST' });
          break;

        // Memory keys
        case 'MPLUS': {
          try {
            const v = st.result ? parseFloat(st.result) : evaluate(st.input);
            mPlus(v);
            dispatch({ type: 'SET_VAR', name: 'M', val: mRecall() });
            dispatch({ type: 'SET_HAS_M', v: true });
          } catch {
            dispatch({ type: 'SET_ERROR', v: 'Math Error' });
          }
          break;
        }
        case 'MMINUS': {
          try {
            const v = st.result ? parseFloat(st.result) : evaluate(st.input);
            mMinus(v);
            dispatch({ type: 'SET_VAR', name: 'M', val: mRecall() });
            dispatch({ type: 'SET_HAS_M', v: true });
          } catch {
            dispatch({ type: 'SET_ERROR', v: 'Math Error' });
          }
          break;
        }
        case 'ANS':
          dispatch({ type: 'APPEND', v: 'Ans' });
          break;
        case 'PREANS':
          dispatch({ type: 'APPEND', v: 'PreAns' });
          break;

        // Math functions
        case 'SIN':
          dispatch({ type: 'APPEND', v: 'sin(' });
          break;
        case 'COS':
          dispatch({ type: 'APPEND', v: 'cos(' });
          break;
        case 'TAN':
          dispatch({ type: 'APPEND', v: 'tan(' });
          break;
        case 'ASIN':
          dispatch({ type: 'APPEND', v: 'asin(' });
          break;
        case 'ACOS':
          dispatch({ type: 'APPEND', v: 'acos(' });
          break;
        case 'ATAN':
          dispatch({ type: 'APPEND', v: 'atan(' });
          break;
        case 'HYP':
          dispatch({ type: 'APPEND', v: 'sinh(' });
          break;
        case 'SQRT':
          dispatch({ type: 'APPEND', v: 'sqrt(' });
          break;
        case 'CBRT':
          dispatch({ type: 'APPEND', v: 'cbrt(' });
          break;
        case 'SQ':
          dispatch({ type: 'APPEND', v: '^2' });
          break;
        case 'CUBE':
          dispatch({ type: 'APPEND', v: '^3' });
          break;
        case 'POW':
          dispatch({ type: 'APPEND', v: '^' });
          break;
        case 'LOG':
          dispatch({ type: 'APPEND', v: 'log(' });
          break;
        case 'LN':
          dispatch({ type: 'APPEND', v: 'ln(' });
          break;
        case 'EXP':
          dispatch({ type: 'APPEND', v: 'e^' });
          break;
        case '10X':
        case '10X2':
          dispatch({ type: 'APPEND', v: '10^' });
          break;
        case 'EXP10':
          dispatch({ type: 'APPEND', v: '×10^' });
          break;
        case 'PI':
          dispatch({ type: 'APPEND', v: 'π' });
          break;
        case 'EULER':
          dispatch({ type: 'APPEND', v: 'e' });
          break;
        case 'FACT':
          dispatch({ type: 'APPEND', v: '!' });
          break;
        case 'RECIP':
          dispatch({ type: 'APPEND', v: '^(-1)' });
          break;
        case 'FRAC':
          dispatch({ type: 'APPEND', v: '/' });
          break;
        case 'LPAR':
          dispatch({ type: 'APPEND', v: '(' });
          break;
        case 'RPAR':
          dispatch({ type: 'APPEND', v: ')' });
          break;
        case 'NEG':
          dispatch({ type: 'APPEND', v: '(-)' });
          break;
        case 'POL':
          dispatch({ type: 'APPEND', v: 'Pol(' });
          break;
        case 'FACTOR': {
          try {
            const v = st.result ? parseFloat(st.result) : evaluate(st.input);
            const factors = factorize(v);
            dispatch({ type: 'SET_RESULT', v: factors.join(' × '), expr: `FACT(${v})` });
          } catch {
            dispatch({ type: 'SET_ERROR', v: 'Math Error' });
          }
          break;
        }
        case 'RAN':
          dispatch({ type: 'APPEND', v: String(ranNum()) });
          break;
        case 'RANINT':
          dispatch({ type: 'APPEND', v: String(ranInt(1, 100)) });
          break;

        // Equal / Evaluate
        case '=': {
          if (!st.input.trim()) return;
          try {
            const val = evaluate(st.input);
            setAns(val);
            const formatted = applyFormat(val, st.dispFormat);
            const frac = toFraction(val);
            dispatch({ type: 'SET_RESULT', v: formatted, frac, expr: st.input });
          } catch (e: any) {
            dispatch({ type: 'SET_ERROR', v: e?.message || 'Syntax Error' });
          }
          break;
        }

        default:
          dispatch({ type: 'APPEND', v: action });
      }
    },
    [st.isShift, st.isAlpha, st.input, st.result, st.dispFormat]
  );

  // Physical keyboard support for desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key >= '0' && e.key <= '9') {
        dispatch({ type: 'APPEND', v: e.key });
        return;
      }
      if (e.key === '.') {
        dispatch({ type: 'APPEND', v: '.' });
        return;
      }
      if (e.key === '+') {
        dispatch({ type: 'APPEND', v: '+' });
        return;
      }
      if (e.key === '-') {
        dispatch({ type: 'APPEND', v: '−' });
        return;
      }
      if (e.key === '*') {
        dispatch({ type: 'APPEND', v: '×' });
        return;
      }
      if (e.key === '/') {
        dispatch({ type: 'APPEND', v: '÷' });
        return;
      }
      if (e.key === '^') {
        dispatch({ type: 'APPEND', v: '^' });
        return;
      }
      if (e.key === '(' || e.key === ')') {
        dispatch({ type: 'APPEND', v: e.key });
        return;
      }
      if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleKeyPress('=', { id: 'EQ', label: '=', action: '=' });
        return;
      }
      if (e.key === 'Backspace') {
        dispatch({ type: 'DEL' });
        return;
      }
      if (e.key === 'Escape') {
        dispatch({ type: 'CLR' });
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKeyPress]);

  const handleSto = (name: string, val: number) => {
    dispatch({ type: 'SET_VAR', name, val });
    dispatch({ type: 'SET', key: 'showSto', val: false });
  };

  const handleRcl = (name: string, val: number) => {
    dispatch({ type: 'APPEND', v: String(val) });
    dispatch({ type: 'SET', key: 'showRcl', val: false });
  };

  const showFracResult = st.fracMode && st.fracVal;

  return (
    <div className="classwiz-calculator-scope max-w-4xl mx-auto px-4 py-6 space-y-6">
      {/* Top banner / Sector header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-2xl bg-slate-900/80 border border-slate-800/80 backdrop-blur-md shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500/20 to-sky-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <CalcIcon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                ClassWiz fx-991EX Scientific Emulator
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                100% Offline
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Natural Textbook Display · 12 Modes · High-Precision Math Engine · Unit Conversions
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center">
          <button
            type="button"
            onClick={() => dispatch({ type: 'SET', key: 'showConv', val: true })}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Unit Converter</span>
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'SET', key: 'showConst', val: true })}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>47 Constants</span>
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'CLR_ALL' })}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-xs text-slate-400 hover:text-rose-300 border border-slate-700 transition-colors cursor-pointer"
            title="Reset calculator state"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Grid: Calculator Body + Mode Reference Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Calculator Body Chassis */}
        <div className="lg:col-span-7 flex justify-center">
          <div className="calculator-body">
            {/* Calculator Header Brand Strip */}
            <div className="calc-header">
              <div>
                <span className="calc-brand">CLASSWIZ</span>
                <span style={{ fontSize: '7px', color: '#666', marginLeft: '5px' }}>fx-991EX style</span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="calc-model">NATURAL-V.P.A.M.</div>
                <div className="calc-classwiz">HIGH-RESOLUTION LCD</div>
              </div>
            </div>

            {/* Solar Cell Accent Strip */}
            <div className="solar-cell" />

            {/* LCD Display Outer Case */}
            <div className="display-outer">
              <div className="display-inner">
                {/* 1. Mode Menu Screen Overlay */}
                {st.showMenu ? (
                  <MenuScreen
                    onSelect={(m) => dispatch({ type: 'SET_MODE', v: m })}
                    currentMode={st.mode}
                  />
                ) : st.mode !== 'CALC' ? (
                  /* 2. Sub-mode specialized screen */
                  <div>
                    {st.mode === 'CMPLX' && <ComplexMode />}
                    {st.mode === 'BASEN' && <BaseNMode />}
                    {st.mode === 'MATRIX' && <MatrixMode />}
                    {st.mode === 'VECTOR' && <VectorMode />}
                    {st.mode === 'STAT' && <StatMode />}
                    {st.mode === 'DIST' && <DistributionMode />}
                    {st.mode === 'SHEET' && <SpreadsheetMode />}
                    {st.mode === 'TABLE' && <TableMode />}
                    {st.mode === 'EQN' && <EquationMode />}
                    {st.mode === 'INEQ' && <EquationMode />}
                    {st.mode === 'RATIO' && <RatioMode />}
                  </div>
                ) : (
                  /* 3. Main Calculate Natural Display */
                  <>
                    <div className="display-status">
                      <div className="status-left">
                        <span className={`status-icon${st.isShift ? ' shift-active' : ''}`}>S</span>
                        <span className={`status-icon${st.isAlpha ? ' alpha-active' : ''}`}>A</span>
                        {st.hasM && <span className="status-icon active">M</span>}
                      </div>
                      <div className="status-right">
                        <span className="status-icon active">{st.angleMode}</span>
                        {st.dispFormat !== 'NORM' && <span className="status-icon active">{st.dispFormat}</span>}
                        {showFracResult && <span className="status-icon active">a/b</span>}
                      </div>
                    </div>

                    {/* Input Line */}
                    <div className={`display-input${st.input.length > 22 ? ' small' : ''} has-cursor`}>
                      {st.input || '0'}
                    </div>

                    {/* Result Line */}
                    {(st.result || st.error) && (
                      <div
                        className={[
                          'display-result',
                          st.error ? ' error' : '',
                          (st.result || st.error).length > 14 ? ' small' : ''
                        ].join('')}
                      >
                        {st.error
                          ? st.error
                          : showFracResult && st.fracVal
                            ? `${st.fracVal.n}/${st.fracVal.d}`
                            : st.result}
                      </div>
                    )}

                    {/* Calculation History Preview when Idle */}
                    {!st.result && !st.error && st.history.length > 0 && (
                      <div className="history-panel">
                        {[...st.history]
                          .reverse()
                          .slice(0, 3)
                          .map((h, i) => (
                            <div className="history-item" key={i}>
                              <span>{h.expr.substring(0, 20)}</span>
                              <span>{h.result}</span>
                            </div>
                          ))}
                      </div>
                    )}

                    {/* Active stored variables hints */}
                    {Object.entries(st.vars).some(([, v]) => v !== 0) && (
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 3,
                          right: 6,
                          display: 'flex',
                          gap: 4,
                          flexWrap: 'wrap',
                          opacity: 0.6,
                          maxWidth: '90%'
                        }}
                      >
                        {Object.entries(st.vars)
                          .filter(([, v]) => v !== 0)
                          .map(([k, v]) => (
                            <span
                              key={k}
                              style={{
                                fontFamily: 'var(--font-display)',
                                fontSize: '7px',
                                color: 'var(--lcd-dark)'
                              }}
                            >
                              {k}={parseFloat(String(v)).toPrecision(3)}
                            </span>
                          ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Keyboard Grid */}
            <Keyboard
              isShift={st.isShift}
              isAlpha={st.isAlpha}
              angleMode={st.angleMode}
              onAngleMode={(m) => dispatch({ type: 'SET_ANGLE', v: m })}
              onPress={handleKeyPress}
            />
          </div>
        </div>

        {/* Side Panel: Mode guide & quick instructions */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300 space-y-3">
            <div className="flex items-center gap-2 text-cyan-400 font-bold text-sm">
              <Layers className="w-4 h-4" />
              <span>Available Calculator Modes</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">1. Calculate:</span> Basic/scientific math & calculus
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">2. Complex:</span> a+bi cartesian & polar forms
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">3. Base-N:</span> DEC, BIN, OCT, HEX & logic
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">4. Matrix:</span> Up to 4x4 det, inverse, Rref
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">5. Vector:</span> 3D dot, cross product, angles
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">6. Statistics:</span> 1-Var & linear regression
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">7. Distribution:</span> Normal, t, Chi², Binomial
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">8. Spreadsheet:</span> 5x45 grid with cell formulas
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">9. Table:</span> Generate f(x) values over ranges
              </div>
              <div className="p-2 rounded-lg bg-slate-800/60 border border-slate-700/50">
                <span className="font-semibold text-white">10. Equation:</span> Quadratic, cubic, linear systems
              </div>
            </div>
            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span>Press <strong className="text-white">MENU</strong> to switch modes anytime</span>
              <button
                type="button"
                onClick={() => dispatch({ type: 'SET_MODE', v: 'CALC' })}
                className="text-cyan-400 hover:underline font-semibold cursor-pointer"
              >
                Return to Mode 1
              </button>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300 space-y-2.5">
            <div className="flex items-center gap-2 text-sky-400 font-bold text-sm">
              <BookOpen className="w-4 h-4" />
              <span>Key Features & Controls</span>
            </div>
            <ul className="space-y-1.5 text-[11px] text-slate-300 list-disc list-inside">
              <li>
                <strong className="text-amber-400">SHIFT:</strong> Accesses yellow secondary functions (SOLVE, d/dx, x!, STO, Pol, etc.).
              </li>
              <li>
                <strong className="text-rose-400">ALPHA:</strong> Accesses red variable registers (A, B, C, D, E, F, x, y, m).
              </li>
              <li>
                <strong className="text-cyan-400">S⇔D:</strong> Toggles fractional display (<code className="text-slate-100">a/b</code>) and decimal output.
              </li>
              <li>
                <strong className="text-slate-200">Keyboard shortcuts:</strong> Digits, +, -, *, /, ^, Enter/(=), Backspace, Escape.
              </li>
              <li>
                <strong className="text-slate-200">Numerical Calculus:</strong> Adaptive 15-point Gauss-Kronrod integration & 5-point central differentiation.
              </li>
            </ul>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800/80 text-[10px] text-slate-500 leading-relaxed">
            <p className="font-semibold text-slate-400 mb-1">Notice of Independent Implementation:</p>
            This calculator is an independent, offline educational tool developed for NEXORA students inspired by standard scientific workflows. It is not affiliated with, endorsed by, or sponsored by CASIO Computer Co., Ltd.
          </div>
        </div>
      </div>

      {/* Overlays & Dialogs */}
      {st.showConv && <EngineerConvert onClose={() => dispatch({ type: 'SET', key: 'showConv', val: false })} />}
      {st.showConst && (
        <ConstantsPanel
          onSelect={(v) => {
            dispatch({ type: 'APPEND', v: String(v) });
            dispatch({ type: 'SET', key: 'showConst', val: false });
          }}
          onClose={() => dispatch({ type: 'SET', key: 'showConst', val: false })}
        />
      )}
      {st.showSto && (
        <StoDialog
          currentValue={st.result || st.input}
          vars={st.vars}
          onStore={handleSto}
          onClose={() => dispatch({ type: 'SET', key: 'showSto', val: false })}
        />
      )}
      {st.showRcl && (
        <RclDialog vars={st.vars} onRecall={handleRcl} onClose={() => dispatch({ type: 'SET', key: 'showRcl', val: false })} />
      )}
      {st.showSolve && (
        <SolveDialog
          expr={st.input || 'x^2 - 4'}
          vars={st.vars}
          onResult={(val, vname) => {
            dispatch({ type: 'SET_RESULT', v: String(val), frac: toFraction(val), expr: `SOLVE(${st.input})` });
            dispatch({ type: 'SET_VAR', name: vname, val });
          }}
          onClose={() => dispatch({ type: 'SET', key: 'showSolve', val: false })}
        />
      )}
      {st.showIntegral && (
        <IntegralDialog
          onResult={(v) => dispatch({ type: 'SET_RESULT', v: String(v), frac: toFraction(v), expr: '∫ result' })}
          onClose={() => dispatch({ type: 'SET', key: 'showIntegral', val: false })}
        />
      )}
      {st.showDeriv && (
        <DerivDialog
          onResult={(v) => dispatch({ type: 'SET_RESULT', v: String(v), frac: toFraction(v), expr: 'd/dx result' })}
          onClose={() => dispatch({ type: 'SET', key: 'showDeriv', val: false })}
        />
      )}
      {st.showSigma && (
        <SigmaDialog
          onResult={(v) => dispatch({ type: 'SET_RESULT', v: String(v), frac: toFraction(v), expr: '∑ result' })}
          onClose={() => dispatch({ type: 'SET', key: 'showSigma', val: false })}
        />
      )}
      {st.showSetup && (
        <SetupPanel
          dispFormat={st.dispFormat}
          onFormat={(f) => {
            dispatch({ type: 'SET_FORMAT', v: f });
            dispatch({ type: 'SET', key: 'showSetup', val: false });
          }}
          onClose={() => dispatch({ type: 'SET', key: 'showSetup', val: false })}
        />
      )}
      {showHistory && (
        <HistoryPanel
          history={st.history}
          onSelect={(expr, res) => {
            dispatch({ type: 'SET_INPUT', v: expr });
            dispatch({ type: 'SET_RESULT', v: res, frac: null, expr });
          }}
          onClose={() => setShowHistory(false)}
        />
      )}
    </div>
  );
};
