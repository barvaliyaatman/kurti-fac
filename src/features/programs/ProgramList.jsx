import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  Plus,
  Calendar,
  Layers,
  Eye,
  Edit,
  Trash2,
  RefreshCw,
  FolderOpen,
  X,
} from 'lucide-react';
import { api } from '../../services/api';

export default function ProgramList({
  canManagePrograms = false,
  onSelectProgram,
  onNewProgram,
  onEditProgram,
}) {
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Search & Filter state
  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const fetchPrograms = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await api.getPrograms({
        search: search.trim() || undefined,
        party: partyFilter.trim() || undefined,
        date: dateFilter.trim() || undefined,
      });
      setPrograms(res.data || []);
    } catch (err) {
      setError(err.message || 'Failed to fetch programs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPrograms();
  }, [search, partyFilter, dateFilter]);

  const handleDelete = async (id, designNo, e) => {
    e.stopPropagation();
    if (!canManagePrograms) return;
    if (!window.confirm(`Are you sure you want to delete Design ${designNo}?`)) return;

    try {
      await api.deleteProgram(id);
      fetchPrograms();
    } catch (err) {
      alert(err.message || 'Failed to delete program');
    }
  };

  const handleClearFilters = () => {
    setSearch('');
    setPartyFilter('');
    setDateFilter('');
  };

  const hasFilters = Boolean(search || partyFilter || dateFilter);

  // Stats calculation
  const totalPrograms = programs.length;
  const totalPcsAll = programs.reduce((acc, p) => acc + (p.total_pcs || 0), 0);

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', paddingBottom: 60 }}>
      {/* Top Header & Action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 14,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>Designs & Programs</h1>
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
            Production plans, color breakdowns, and fabric receipts.
          </p>
        </div>

        {canManagePrograms && typeof onNewProgram === 'function' && (
          <button className="btn-primary" onClick={onNewProgram}>
            <Plus size={16} />
            <span>New Program</span>
          </button>
        )}
      </div>

      {/* Quick Summary Pill Bar */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: 8,
          marginBottom: 14,
        }}
      >
        <div className="card" style={{ padding: '8px 12px' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-muted)' }}>
            PROGRAMS
          </div>
          <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--color-primary)' }}>
            {totalPrograms}
          </div>
        </div>

        <div className="card" style={{ padding: '8px 12px' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-muted)' }}>
            TOTAL PLANNED PCS
          </div>
          <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--color-text-main)' }}>
            {totalPcsAll}
          </div>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div
        className="card"
        style={{
          padding: 10,
          marginBottom: 14,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <div style={{ flex: '2 1 180px', position: 'relative' }}>
          <input
            type="text"
            placeholder="Search Design No, Party, Remarks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 30, fontSize: 13 }}
          />
          <Search
            size={14}
            color="var(--color-text-muted)"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
          />
        </div>

        <div style={{ flex: '1 1 130px' }}>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            style={{ fontSize: 13, padding: '7px 8px' }}
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={handleClearFilters}
            style={{ fontSize: 12 }}
          >
            <X size={13} />
            <span>Clear</span>
          </button>
        )}

        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={fetchPrograms}
          disabled={loading}
          style={{ padding: '7px 9px' }}
          title="Refresh"
        >
          <RefreshCw size={13} className={loading ? 'spinner spinner-dark' : ''} />
        </button>
      </div>

      {error && (
        <div
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--color-error-light)',
            color: 'var(--color-error)',
            borderRadius: 'var(--radius-md)',
            marginBottom: 14,
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {/* Content Area */}
      {loading && programs.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center' }}>
          <div className="spinner spinner-dark" style={{ width: 24, height: 24, margin: '0 auto 12px' }} />
          <p style={{ color: 'var(--color-text-muted)', fontSize: 13 }}>Loading programs...</p>
        </div>
      ) : programs.length === 0 ? (
        <div
          className="card"
          style={{
            padding: '40px 20px',
            textAlign: 'center',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          <FolderOpen size={36} color="var(--color-text-muted)" style={{ margin: '0 auto 10px' }} />
          <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>No Programs Found</h3>
          <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 16 }}>
            {hasFilters
              ? 'No design matched your search/filter criteria.'
              : canManagePrograms
                ? 'Create your first Design & Program to start production planning.'
                : 'No Design & Program records are available yet.'}
          </p>
          {hasFilters ? (
            <button className="btn-secondary" onClick={handleClearFilters}>
              Clear Filters
            </button>
          ) : (
            canManagePrograms && typeof onNewProgram === 'function' && (
              <button className="btn-primary" onClick={onNewProgram}>
                <Plus size={15} />
                <span>Create New Program</span>
              </button>
            )
          )}
        </div>
      ) : (
        <>
          {/* Mobile View: Compact Cards (Hidden on md screens via CSS media query) */}
          <div className="mobile-list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {programs.map((p) => (
              <div
                key={p.id}
                className="card program-mobile-card"
                onClick={() => onSelectProgram(p.id)}
                style={{
                  cursor: 'pointer',
                  padding: 12,
                  transition: 'border-color 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                  <div>
                    <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-text-main)' }}>
                      Design {p.design_no}
                    </span>
                    {p.party_name && (
                      <span
                        style={{
                          fontSize: 12,
                          color: 'var(--color-text-muted)',
                          marginLeft: 8,
                          fontWeight: 500,
                        }}
                      >
                        • {p.party_name}
                      </span>
                    )}
                  </div>
                  <span
                    className={`badge badge-${(p.status || 'ACTIVE').toLowerCase()}`}
                    style={{ fontSize: 10, padding: '2px 6px' }}
                  >
                    {p.status}
                  </span>
                </div>

                {/* Color swatches & Count */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <div style={{ display: 'flex', gap: 3 }}>
                    {(p.colors || []).slice(0, 5).map((c) => (
                      <span
                        key={c.id}
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: '50%',
                          backgroundColor: c.color_value || '#3B82F6',
                          display: 'inline-block',
                          border: '1px solid rgba(0,0,0,0.1)',
                        }}
                        title={`${c.color_name} (${c.pcs} pcs)`}
                      />
                    ))}
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
                    {p.colors_count} Color{p.colors_count !== 1 ? 's' : ''}
                  </span>
                </div>

                {/* Bottom line: Total PCS & Date */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    borderTop: '1px solid var(--color-surface-muted)',
                    paddingTop: 8,
                    fontSize: 12,
                  }}
                >
                  <span style={{ fontWeight: 700, color: 'var(--color-primary)', fontSize: 14 }}>
                    {p.total_pcs} PCS
                  </span>
                  <span style={{ color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Calendar size={12} />
                    {p.program_date}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop View: Full Compact Table */}
          <div className="desktop-table table-container">
            <table>
              <thead>
                <tr>
                  <th>Design No.</th>
                  <th>Date</th>
                  <th>Party</th>
                  <th>Colors</th>
                  <th style={{ textAlign: 'right' }}>Total PCS</th>
                  <th style={{ textAlign: 'right' }}>Fabric Meter</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'center', width: 110 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {programs.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => onSelectProgram(p.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td style={{ fontWeight: 700, color: 'var(--color-text-main)' }}>
                      Design {p.design_no}
                    </td>
                    <td>{p.program_date}</td>
                    <td style={{ color: p.party_name ? 'var(--color-text-main)' : 'var(--color-text-muted)' }}>
                      {p.party_name || '—'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ display: 'flex', gap: 3 }}>
                          {(p.colors || []).map((c) => (
                            <span
                              key={c.id}
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: '50%',
                                backgroundColor: c.color_value || '#3B82F6',
                                display: 'inline-block',
                                border: '1px solid rgba(0,0,0,0.1)',
                              }}
                              title={`${c.color_name} (${c.pcs} pcs)`}
                            />
                          ))}
                        </div>
                        <span style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
                          ({p.colors_count})
                        </span>
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--color-primary)' }}>
                      {p.total_pcs} PCS
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 500 }}>
                      {p.total_fabric_meter.toFixed(2)} m
                    </td>
                    <td>
                      <span className={`badge badge-${(p.status || 'ACTIVE').toLowerCase()}`}>
                        {p.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div
                        style={{ display: 'flex', justifyContent: 'center', gap: 4 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => onSelectProgram(p.id)}
                          title="View Details"
                          style={{ padding: '4px 6px' }}
                        >
                          <Eye size={13} />
                        </button>
                        {canManagePrograms && typeof onEditProgram === 'function' && (
                          <button
                            className="btn-secondary btn-sm"
                            onClick={() => onEditProgram(p.id)}
                            title="Edit Program"
                            style={{ padding: '4px 6px' }}
                          >
                            <Edit size={13} />
                          </button>
                        )}
                        {canManagePrograms && (
                          <button
                            className="btn-danger btn-sm"
                            onClick={(e) => handleDelete(p.id, p.design_no, e)}
                            title="Delete Program"
                            style={{ padding: '4px 6px' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Responsive Style Tag for Mobile / Desktop Switching */}
      <style>{`
        @media (min-width: 768px) {
          .mobile-list {
            display: none !important;
          }
          .desktop-table {
            display: block !important;
          }
        }
        @media (max-width: 767px) {
          .mobile-list {
            display: flex !important;
          }
          .desktop-table {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}

