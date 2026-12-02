import { RadioTower, Settings, Zap } from "lucide-react";

interface NavbarProps {
  onCompare: () => void;
  onMethodology: () => void;
  compareCount: number;
}

export function Navbar({ onCompare, onMethodology, compareCount }: NavbarProps) {
  return (
    <header className="navbar">
      <div className="brand">
        <div className="logo"><RadioTower size={17} /></div>
        <strong>SignalScout</strong>
        <span>Beta</span>
      </div>
      <nav aria-label="Main navigation">
        <button type="button" className="active" aria-current="page" disabled>Explore</button>
        <button type="button" onClick={onCompare}>Compare {compareCount > 0 && <b>{compareCount}</b>}</button>
        <button type="button" onClick={onMethodology}>Methodology</button>
      </nav>
      <div className="nav-actions">
        <button type="button" className="equipment" title="Starlink is the supported equipment" disabled>
          <Zap size={14} /> Starlink
        </button>
        <button type="button" className="icon-button" aria-label="Settings unavailable" disabled>
          <Settings size={17} />
        </button>
      </div>
    </header>
  );
}
