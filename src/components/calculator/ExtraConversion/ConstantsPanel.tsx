import React, { useState } from 'react';
import { CONSTANTS, type PhysicalConstant } from '../../../services/calculator/constants';

interface ConstantsPanelProps {
  onSelect: (value: number) => void;
  onClose: () => void;
}

export const ConstantsPanel: React.FC<ConstantsPanelProps> = ({ onSelect, onClose }) => {
  const [search, setSearch] = useState('');
  const cats = [...new Set(CONSTANTS.map((c) => c.category))];
  const [cat, setCat] = useState('All');

  const filtered = CONSTANTS.filter(
    (c) =>
      (cat === 'All' || c.category === cat) &&
      (c.name.toLowerCase().includes(search.toLowerCase()) ||
        c.symbol.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div
      className="conv-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="conv-modal">
        <div className="conv-title">⚡ 47 PHYSICAL CONSTANTS (fx-991EX Built-in)</div>
        <input
          placeholder="Search constant or symbol (e.g. c, h, G, electron)..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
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
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px', marginBottom: '8px' }}>
          {['All', ...cats].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              style={{
                fontSize: '8px',
                padding: '2px 5px',
                background: cat === c ? '#d4640a' : '#2a2a30',
                color: cat === c ? 'white' : '#c0c0c0',
                border: '1px solid ' + (cat === c ? '#d4640a' : '#3a3a40'),
                borderRadius: '3px',
                cursor: 'pointer',
                fontFamily: 'var(--font-label)'
              }}
            >
              {c}
            </button>
          ))}
        </div>
        <div style={{ maxHeight: '280px', overflowY: 'auto' }}>
          {filtered.map((c: PhysicalConstant) => (
            <div
              key={c.id}
              onClick={() => {
                onSelect(c.value);
                onClose();
              }}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '6px 8px',
                borderBottom: '1px solid #2a2a32',
                cursor: 'pointer',
                borderRadius: '4px',
                transition: 'background 0.1s'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(90, 143, 208, 0.15)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <div>
                <div style={{ fontFamily: 'var(--font-label)', fontSize: '11px', color: '#f0f0f0', fontWeight: 'bold' }}>
                  {c.name}
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '9px', color: '#888' }}>
                  {c.symbol} [{c.unit}]
                </div>
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '10px',
                  color: '#5adf5a',
                  textAlign: 'right',
                  alignSelf: 'center'
                }}
              >
                {String(c.value)}
              </div>
            </div>
          ))}
        </div>
        <button type="button" onClick={onClose} className="conv-close">
          ✕ CLOSE
        </button>
      </div>
    </div>
  );
};
