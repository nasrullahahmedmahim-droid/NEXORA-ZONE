import React from 'react';

export interface AppMenuItem {
  num: number;
  name: string;
  icon: string;
  mode: string;
}

export const APPS: AppMenuItem[] = [
  { num: 1, name: 'Calculate', icon: '1+1', mode: 'CALC' },
  { num: 2, name: 'Complex', icon: 'a+bi', mode: 'CMPLX' },
  { num: 3, name: 'Base-N', icon: '16₂', mode: 'BASEN' },
  { num: 4, name: 'Matrix', icon: '[M]', mode: 'MATRIX' },
  { num: 5, name: 'Vector', icon: '→v', mode: 'VECTOR' },
  { num: 6, name: 'Statistics', icon: '📊', mode: 'STAT' },
  { num: 7, name: 'Distribtn', icon: '🔔', mode: 'DIST' },
  { num: 8, name: 'Spreadsh', icon: '田', mode: 'SHEET' },
  { num: 9, name: 'Table', icon: 'f(x)', mode: 'TABLE' },
  { num: 10, name: 'Equation', icon: 'xⁿ', mode: 'EQN' },
  { num: 11, name: 'Inequalty', icon: '≥', mode: 'INEQ' },
  { num: 12, name: 'Ratio', icon: 'a:b', mode: 'RATIO' }
];

interface MenuScreenProps {
  onSelect: (mode: string) => void;
  currentMode: string;
}

export const MenuScreen: React.FC<MenuScreenProps> = ({ onSelect, currentMode }) => {
  return (
    <div className="menu-screen">
      <div className="menu-title">- CLASSWIZ MODE MENU -</div>
      <div className="menu-grid">
        {APPS.map((app) => (
          <div
            key={app.num}
            className={`menu-item${currentMode === app.mode ? ' selected' : ''}`}
            onClick={() => onSelect(app.mode)}
            role="button"
            tabIndex={0}
          >
            <div className="menu-num">{app.num}</div>
            <div className="menu-icon">{app.icon}</div>
            <div className="menu-name">{app.name}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
