import React from 'react';
import { Compass, CalendarDays, Users, Ticket, Plus, Sparkles } from 'lucide-react';
type Tab = 'aggregator' | 'itinerary' | 'expenses' | 'passes';
interface NavbarProps {
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  onOpenHostModal: () => void;
  passesCount: number;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  events?: unknown[];
  isTicketmasterConnected?: boolean;
  isSearchingTicketmaster?: boolean;
  onSubmitSearch?: (query: string) => void;
}
const links = [
  { id: 'aggregator', label: 'Discover', icon: Compass },
  { id: 'itinerary', label: 'Planner', icon: CalendarDays },
  { id: 'expenses', label: 'Budget', icon: Users },
  { id: 'passes', label: 'Passes', icon: Ticket },
] as const;
export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab, onOpenHostModal }) => (
  <header className="site-header">
    <div className="header-inner">
      <button className="brand-lockup" onClick={() => setActiveTab('aggregator')} aria-label="AfterGlow home">
        <span className="brand-mark"><Sparkles size={22} strokeWidth={2.2} /></span>
        <span className="brand-name">After<span>Glow</span></span>
      </button>
      <nav className="main-nav" aria-label="Main navigation">
        {links.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setActiveTab(id)} aria-current={activeTab === id ? 'page' : undefined}
            className={activeTab === id ? 'nav-link active' : 'nav-link'}>
            <Icon size={17} /><span>{label}</span>
          </button>
        ))}
      </nav>
      <button className="host-button" onClick={onOpenHostModal}><Plus size={17} /><span>Host event</span></button>
    </div>
  </header>
);
