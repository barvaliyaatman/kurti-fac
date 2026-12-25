import React, { useState } from 'react';
import { Layers, Plus, List, Shirt, Factory } from 'lucide-react';
import ProgramList from './features/programs/ProgramList';
import ProgramForm from './features/programs/ProgramForm';
import ProgramDetail from './features/programs/ProgramDetail';

export default function App() {
  const [currentView, setCurrentView] = useState('list'); // 'list' | 'new' | 'edit' | 'detail'
  const [selectedProgramId, setSelectedProgramId] = useState(null);

  const navigateToList = () => {
    setCurrentView('list');
    setSelectedProgramId(null);
  };

  const navigateToNew = () => {
    setSelectedProgramId(null);
    setCurrentView('new');
  };

  const navigateToDetail = (id) => {
    setSelectedProgramId(id);
    setCurrentView('detail');
  };

  const navigateToEdit = (id) => {
    setSelectedProgramId(id);
    setCurrentView('edit');
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Top Application Header */}
      <header
        style={{
          backgroundColor: '#ffffff',
          borderBottom: '1px solid var(--color-border)',
          position: 'sticky',
          top: 0,
          zIndex: 40,
        }}
      >
        <div
          style={{
            maxWidth: 1000,
            margin: '0 auto',
            padding: '10px 16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div
            onClick={navigateToList}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <Factory size={18} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>
                Kurti Factory Production
              </div>
              <div style={{ fontSize: 11, color: 'var(--color-text-muted)', lineHeight: 1 }}>
                Phase 1 • Design + Program
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={currentView === 'list' ? 'btn-secondary btn-sm' : 'btn-sm'}
              onClick={navigateToList}
              style={{
                backgroundColor: currentView === 'list' ? 'var(--color-surface-muted)' : 'transparent',
                color: 'var(--color-text-main)',
              }}
            >
              <List size={14} />
              <span className="nav-text">Programs</span>
            </button>

            <button
              className="btn-primary btn-sm"
              onClick={navigateToNew}
            >
              <Plus size={14} />
              <span className="nav-text">+ New</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main App Container */}
      <main style={{ flex: 1, padding: '16px 12px' }}>
        {currentView === 'list' && (
          <ProgramList
            onSelectProgram={navigateToDetail}
            onNewProgram={navigateToNew}
            onEditProgram={navigateToEdit}
          />
        )}

        {currentView === 'new' && (
          <ProgramForm
            onCancel={navigateToList}
            onSuccess={navigateToList}
          />
        )}

        {currentView === 'edit' && (
          <ProgramForm
            programId={selectedProgramId}
            onCancel={() => navigateToDetail(selectedProgramId)}
            onSuccess={() => navigateToDetail(selectedProgramId)}
          />
        )}

        {currentView === 'detail' && (
          <ProgramDetail
            programId={selectedProgramId}
            onBack={navigateToList}
            onEdit={navigateToEdit}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="mobile-bottom-nav"
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: '#ffffff',
          borderTop: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-around',
          padding: '8px 0',
          zIndex: 40,
        }}
      >
        <button
          onClick={navigateToList}
          style={{
            flexDirection: 'column',
            gap: 2,
            color: currentView === 'list' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            fontSize: 10,
            fontWeight: 600,
          }}
        >
          <List size={18} />
          <span>Programs</span>
        </button>

        <button
          onClick={navigateToNew}
          style={{
            flexDirection: 'column',
            gap: 2,
            color: currentView === 'new' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            fontSize: 10,
            fontWeight: 600,
          }}
        >
          <Plus size={18} />
          <span>New Program</span>
        </button>
      </nav>

      {/* Responsive styles */}
      <style>{`
        @media (min-width: 640px) {
          .mobile-bottom-nav {
            display: none !important;
          }
        }
        @media (max-width: 639px) {
          .nav-text {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}

