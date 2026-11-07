import React from 'react';
import { Key } from './Key';
import { KEY_ROWS, EXTRA_CONV_KEY, type KeyDef } from './keyLayout';
import type { AngleMode } from '../../services/calculator/calculatorEngine';

interface KeyboardProps {
  isShift: boolean;
  isAlpha: boolean;
  angleMode: AngleMode;
  onAngleMode: (m: AngleMode) => void;
  onPress: (action: string, keyDef: KeyDef) => void;
}

export const Keyboard: React.FC<KeyboardProps> = ({
  isShift,
  isAlpha,
  angleMode,
  onAngleMode,
  onPress
}) => {
  return (
    <div className="keyboard-section">
      {/* Angle mode toggle strip */}
      <div className="mode-strip">
        {(['DEG', 'RAD', 'GRAD'] as AngleMode[]).map((m) => (
          <button
            key={m}
            type="button"
            className={`mode-strip-btn${angleMode === m ? ' active' : ''}`}
            onClick={() => onAngleMode(m)}
          >
            {m}
          </button>
        ))}
      </div>

      {/* All 60 functional key rows */}
      {KEY_ROWS.map((row, ri) => (
        <div className="key-row" key={ri}>
          {row.map((keyDef) => (
            <Key
              key={keyDef.id}
              keyDef={keyDef}
              isShift={isShift}
              isAlpha={isAlpha}
              onPress={onPress}
            />
          ))}
        </div>
      ))}

      {/* Extra engineering unit converter button */}
      <div
        className="key-row"
        style={{ marginTop: '6px', borderTop: '1px solid #2a2a30', paddingTop: '6px' }}
      >
        <Key
          keyDef={{ ...EXTRA_CONV_KEY, width: 7.5 }}
          isShift={false}
          isAlpha={false}
          onPress={onPress}
        />
      </div>
    </div>
  );
};
