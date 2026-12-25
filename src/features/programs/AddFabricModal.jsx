import React, { useState } from 'react';
import { X, Plus, AlertCircle, Check } from 'lucide-react';
import { api } from '../../services/api';

export default function AddFabricModal({ programColor, onClose, onSuccess }) {
  const [meter, setMeter] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().split('T')[0]);
  const [remarks, setRemarks] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const meterNum = parseFloat(meter);
    if (isNaN(meterNum) || meterNum <= 0) {
      setError('Fabric meter must be greater than 0');
      return;
    }
    if (!entryDate) {
      setError('Entry date is required');
      return;
    }

    setLoading(true);
    try {
      await api.addFabricEntry(programColor.id, {
        receivedMeter: meterNum,
        entryDate,
        remarks: remarks.trim() || undefined,
      });
      onSuccess();
    } catch (err) {
      setError(err.message || 'Failed to add fabric entry');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  backgroundColor: programColor.color_value || '#3B82F6',
                  display: 'inline-block',
                }}
              />
              Add Fabric Receipt: {programColor.color_name}
            </h3>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Record a new dated fabric arrival. Previous receipts remain unchanged.
            </p>
          </div>
          <button onClick={onClose} style={{ padding: 4, color: 'var(--color-text-muted)' }}>
            <X size={18} />
          </button>
        </div>

        {error && (
          <div
            style={{
              padding: '8px 12px',
              backgroundColor: 'var(--color-error-light)',
              color: 'var(--color-error)',
              borderRadius: 'var(--radius-md)',
              fontSize: 13,
              marginBottom: 14,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 12 }}>
            <label>Received Meter *</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="e.g. 60.00"
              value={meter}
              onChange={(e) => setMeter(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <label>Receipt Date *</label>
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              required
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label>Remarks / Lot Info (Optional)</label>
            <input
              type="text"
              placeholder="e.g. Lot E, Thaan 5, Dyeing receipt"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? (
                <>
                  <div className="spinner" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Plus size={15} />
                  <span>Save Receipt</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

