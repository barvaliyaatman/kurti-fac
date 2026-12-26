import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Edit,
  Plus,
  Calendar,
  User,
  Layers,
  Palette,
  FileText,
  Clock,
  Sparkles,
  Info,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import AddColorModal from './AddColorModal';
import AddFabricModal from './AddFabricModal';

export default function ProgramDetail({
  canManagePrograms = false,
  programId,
  onBack,
  onEdit,
}) {
  const [program, setProgram] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modals
  const [showAddColorModal, setShowAddColorModal] = useState(false);
  const [activeFabricColor, setActiveFabricColor] = useState(null);

  const fetchDetail = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await api.getProgramById(programId);
      setProgram(res.data);
    } catch (err) {
      setError(err.message || 'Failed to fetch program details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetail();
  }, [programId]);

  const handleDeleteFabricEntry = async (entryId) => {
    if (!canManagePrograms) return;
    if (!window.confirm('Are you sure you want to delete this fabric receipt?')) return;
    try {
      await api.deleteFabricEntry(entryId);
      fetchDetail();
    } catch (err) {
      alert(err.message || 'Failed to delete fabric entry');
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div className="spinner spinner-dark" style={{ width: 24, height: 24, margin: '0 auto 12px' }} />
        <p style={{ color: 'var(--color-text-muted)', fontSize: 13 }}>Loading program details...</p>
      </div>
    );
  }

  if (error || !program) {
    return (
      <div className="card" style={{ padding: 24, textAlign: 'center' }}>
        <p style={{ color: 'var(--color-error)', marginBottom: 12 }}>{error || 'Program not found'}</p>
        <button className="btn-secondary" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back to Programs</span>
        </button>
      </div>
    );
  }

  const totalFabricAllColors = (program.colors || []).reduce(
    (acc, c) => acc + (c.fabric_received_total || 0),
    0
  );

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', paddingBottom: 60 }}>
      {/* Navigation & Action Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <button className="btn-secondary btn-sm" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back to List</span>
        </button>

        {canManagePrograms && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn-secondary btn-sm"
              onClick={() => setShowAddColorModal(true)}
            >
              <Plus size={14} />
              <span>+ Add Color</span>
            </button>

            {typeof onEdit === 'function' && (
              <button
                className="btn-primary btn-sm"
                onClick={() => onEdit(program.id)}
              >
                <Edit size={14} />
                <span>Edit Program</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Program Summary Card */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: 12,
            borderBottom: '1px solid var(--color-border)',
            paddingBottom: 14,
            marginBottom: 14,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <h1 style={{ fontSize: 20, fontWeight: 700 }}>
                Design {program.design_no}
              </h1>
              <span
                className={`badge badge-${(program.status || 'ACTIVE').toLowerCase()}`}
              >
                {program.status}
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 16,
                fontSize: 13,
                color: 'var(--color-text-muted)',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Calendar size={14} />
                Program Date: <strong>{program.program_date}</strong>
              </span>
              {program.party_name && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <User size={14} />
                  Party: <strong>{program.party_name}</strong>
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <div
              style={{
                backgroundColor: 'var(--color-primary-light)',
                padding: '8px 14px',
                borderRadius: 'var(--radius-md)',
                textAlign: 'right',
                border: '1px solid #bfdbfe',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 600, color: '#1e40af', textTransform: 'uppercase' }}>
                Total Design PCS
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-primary)' }}>
                {program.total_pcs} PCS
              </div>
            </div>

            <div
              style={{
                backgroundColor: 'var(--color-surface-muted)',
                padding: '8px 14px',
                borderRadius: 'var(--radius-md)',
                textAlign: 'right',
                border: '1px solid var(--color-border)',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                Total Fabric Received
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-text-main)' }}>
                {totalFabricAllColors.toFixed(2)} m
              </div>
            </div>
          </div>
        </div>

        {program.remarks && (
          <div style={{ fontSize: 13, color: 'var(--color-text-muted)', display: 'flex', gap: 6 }}>
            <FileText size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>Remarks: {program.remarks}</span>
          </div>
        )}
      </div>

      {/* Colors & Production Sections */}
      <div style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
          }}
        >
          <h2 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Palette size={16} color="var(--color-primary)" />
            Colors Breakdown ({program.colors.length})
          </h2>

          {canManagePrograms && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => setShowAddColorModal(true)}
            >
              <Plus size={13} />
              <span>+ Add Color</span>
            </button>
          )}
        </div>

        {/* Color Cards List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {program.colors.map((color) => {
            const sizePercent =
              program.total_pcs > 0 ? Math.round((color.pcs / program.total_pcs) * 100) : 0;

            return (
              <div
                key={color.id}
                className="card"
                style={{
                  borderLeft: `4px solid ${color.color_value || '#2563EB'}`,
                  padding: 16,
                }}
              >
                {/* Color Title Bar */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        backgroundColor: color.color_value || '#2563EB',
                        border: '1px solid rgba(0,0,0,0.1)',
                        display: 'inline-block',
                      }}
                    />
                    <h3 style={{ fontSize: 16, fontWeight: 700 }}>{color.color_name}</h3>
                    <span
                      style={{
                        fontSize: 12,
                        color: 'var(--color-text-muted)',
                        backgroundColor: 'var(--color-surface-muted)',
                        padding: '2px 6px',
                        borderRadius: 4,
                      }}
                    >
                      {sizePercent}% of Design
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div
                      style={{
                        fontSize: 16,
                        fontWeight: 700,
                        color: 'var(--color-text-main)',
                        backgroundColor: 'var(--color-surface-muted)',
                        padding: '4px 10px',
                        borderRadius: 'var(--radius-sm)',
                      }}
                    >
                      {color.pcs} PCS
                    </div>

                    {canManagePrograms && (
                      <button
                        className="btn-secondary btn-sm"
                        onClick={() => setActiveFabricColor(color)}
                        title="Add a new fabric receipt for this color"
                      >
                        <Plus size={13} />
                        <span>+ Fabric</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Size Breakup Subsection */}
                <div
                  style={{
                    backgroundColor: 'var(--color-surface-muted)',
                    borderRadius: 'var(--radius-md)',
                    padding: '10px 12px',
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: 'var(--color-text-muted)',
                        textTransform: 'uppercase',
                      }}
                    >
                      Size Breakup
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-success)' }}>
                      Total: {color.size_total} / {color.pcs} PCS ✓
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    {color.size_breakup.map((s) => (
                      <div
                        key={s.id}
                        style={{
                          backgroundColor: 'var(--color-surface)',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '4px 10px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-muted)' }}>
                          {s.size}:
                        </span>
                        <strong style={{ fontSize: 13, color: 'var(--color-text-main)' }}>
                          {s.quantity}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Fabric Receipts Subsection */}
                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--color-text-muted)',
                          textTransform: 'uppercase',
                        }}
                      >
                        Fabric Receipts ({color.fabric_entries.length})
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          backgroundColor: 'var(--color-primary-light)',
                          color: 'var(--color-primary)',
                          padding: '2px 6px',
                          borderRadius: 4,
                        }}
                      >
                        Total: {color.fabric_received_total.toFixed(2)} m
                      </span>
                    </div>

                    {canManagePrograms && (
                      <button
                        className="btn-secondary btn-sm"
                        onClick={() => setActiveFabricColor(color)}
                        style={{ fontSize: 11, padding: '3px 8px' }}
                      >
                        <Plus size={12} />
                        <span>+ Add Receipt</span>
                      </button>
                    )}
                  </div>

                  {color.fabric_entries.length === 0 ? (
                    <p style={{ fontSize: 12, color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                      No fabric receipts recorded for this color yet.
                    </p>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ fontSize: 12 }}>
                        <thead>
                          <tr>
                            <th style={{ padding: '6px 8px' }}># ID</th>
                            <th style={{ padding: '6px 8px' }}>Receipt Date</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Received</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Consumed</th>
                            <th style={{ padding: '6px 8px', textAlign: 'right' }}>Available</th>
                            <th style={{ padding: '6px 8px' }}>Remarks</th>
                            {canManagePrograms && <th style={{ padding: '6px 8px', width: 30 }}></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {color.fabric_entries.map((fe, idx) => (
                            <tr key={fe.id}>
                              <td style={{ padding: '6px 8px', color: 'var(--color-text-muted)' }}>
                                #{fe.id}
                              </td>
                              <td style={{ padding: '6px 8px', fontWeight: 500 }}>
                                {fe.entry_date}
                              </td>
                              <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 600 }}>
                                {fe.received_meter.toFixed(2)} m
                              </td>
                              <td style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--color-text-muted)' }}>
                                {fe.consumed_meter.toFixed(2)} m
                              </td>
                              <td
                                style={{
                                  padding: '6px 8px',
                                  textAlign: 'right',
                                  fontWeight: 600,
                                  color: fe.available_meter > 0 ? 'var(--color-success)' : 'var(--color-text-muted)',
                                }}
                              >
                                {fe.available_meter.toFixed(2)} m
                              </td>
                              <td style={{ padding: '6px 8px', color: 'var(--color-text-muted)' }}>
                                {fe.remarks || '—'}
                              </td>
                              {canManagePrograms && (
                                <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                                  {fe.consumed_meter === 0 && (
                                    <button
                                      onClick={() => handleDeleteFabricEntry(fe.id)}
                                      style={{ color: 'var(--color-text-muted)', padding: 3 }}
                                      title="Delete receipt"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Future Traceability Architectural Note Card */}
      <div
        className="card"
        style={{
          backgroundColor: '#f8fafc',
          borderColor: '#e2e8f0',
          fontSize: 12,
          color: 'var(--color-text-muted)',
          display: 'flex',
          gap: 10,
          alignItems: 'flex-start',
        }}
      >
        <Info size={16} color="var(--color-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong style={{ color: 'var(--color-text-main)' }}>Future Source Traceability Architecture:</strong>
          <p style={{ marginTop: 2 }}>
            Every fabric receipt retains its own unique ID, entry date, and meter balance. When future Embroidery and Hand Work phases are activated, material can be allocated from specific source receipts seamlessly.
          </p>
        </div>
      </div>

      {/* Modals */}
      {canManagePrograms && showAddColorModal && (
        <AddColorModal
          programId={program.id}
          onClose={() => setShowAddColorModal(false)}
          onSuccess={() => {
            setShowAddColorModal(false);
            fetchDetail();
          }}
        />
      )}

      {canManagePrograms && activeFabricColor && (
        <AddFabricModal
          programColor={activeFabricColor}
          onClose={() => setActiveFabricColor(null)}
          onSuccess={() => {
            setActiveFabricColor(null);
            fetchDetail();
          }}
        />
      )}
    </div>
  );
}

