import React, { useState } from 'react';
import { X, Plus, AlertCircle, Sparkles } from 'lucide-react';
import { api } from '../../services/api';

const DEFAULT_SIZES = ['M', 'L', 'XL', 'XXL', '3XL'];

const PRESET_COLORS = [
  { name: 'Red', hex: '#EF4444' },
  { name: 'Maroon', hex: '#881337' },
  { name: 'Navy Blue', hex: '#1E3A8A' },
  { name: 'Royal Blue', hex: '#2563EB' },
  { name: 'Green', hex: '#10B981' },
  { name: 'Olive', hex: '#65A30D' },
  { name: 'Yellow', hex: '#EAB308' },
  { name: 'Mustard', hex: '#CA8A04' },
  { name: 'Pink', hex: '#EC4899' },
  { name: 'Black', hex: '#18181B' },
  { name: 'White', hex: '#F4F4F5' },
  { name: 'Grey', hex: '#64748B' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Purple', hex: '#9333EA' },
];

export default function AddColorModal({ programId, onClose, onSuccess }) {
  const [colorName, setColorName] = useState('');
  const [colorValue, setColorValue] = useState('#2563EB');
  const [pcs, setPcs] = useState('');
  const [sizes, setSizes] = useState(
    DEFAULT_SIZES.map((sz) => ({ size: sz, quantity: 0 }))
  );
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [showCustomSize, setShowCustomSize] = useState(false);

  // Optional initial fabric entry
  const [hasFabric, setHasFabric] = useState(false);
  const [fabricMeter, setFabricMeter] = useState('');
  const [fabricDate, setFabricDate] = useState(new Date().toISOString().split('T')[0]);
  const [fabricRemarks, setFabricRemarks] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const pcsNum = parseInt(pcs, 10) || 0;
  const sizeTotal = sizes.reduce((acc, s) => acc + (parseInt(s.quantity, 10) || 0), 0);
  const isBreakupValid = pcsNum > 0 && sizeTotal === pcsNum;

  // Distribute evenly suggestion helper
  const handleDistributeEvenly = () => {
    if (pcsNum <= 0 || sizes.length === 0) return;
    const count = sizes.length;
    const base = Math.floor(pcsNum / count);
    const remainder = pcsNum % count;

    const distributed = sizes.map((s, idx) => ({
      ...s,
      quantity: base + (idx < remainder ? 1 : 0),
    }));
    setSizes(distributed);
  };

  const handleSizeChange = (index, value) => {
    const val = parseInt(value, 10);
    const updated = [...sizes];
    updated[index].quantity = isNaN(val) ? 0 : Math.max(0, val);
    setSizes(updated);
  };

  const handleAddCustomSize = () => {
    const name = customSizeInput.trim().toUpperCase();
    if (!name) return;
    if (sizes.some((s) => s.size === name)) {
      setError(`Size "${name}" already exists`);
      return;
    }
    setSizes([...sizes, { size: name, quantity: 0 }]);
    setCustomSizeInput('');
    setShowCustomSize(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!colorName.trim()) {
      setError('Color name is required');
      return;
    }
    if (pcsNum <= 0) {
      setError('Color PCS must be greater than 0');
      return;
    }
    if (!isBreakupValid) {
      setError(`Size breakup total (${sizeTotal}) must equal Color PCS (${pcsNum})`);
      return;
    }

    const payload = {
      colorName: colorName.trim(),
      colorValue,
      pcs: pcsNum,
      sizes: sizes.map((s) => ({
        size: s.size,
        quantity: parseInt(s.quantity, 10) || 0,
      })),
      fabricEntries: [],
    };

    if (hasFabric && parseFloat(fabricMeter) > 0) {
      payload.fabricEntries.push({
        receivedMeter: parseFloat(fabricMeter),
        entryDate: fabricDate,
        remarks: fabricRemarks.trim() || undefined,
      });
    }

    setLoading(true);
    try {
      await api.addColorToProgram(programId, payload);
      onSuccess();
    } catch (err) {
      setError(err.message || 'Failed to add color');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>+ Add Color to Program</h3>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Add a new color variation without recreating the program.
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
          {/* Swatches & Color Name */}
          <div style={{ marginBottom: 12 }}>
            <label>Color Swatch & Name *</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {PRESET_COLORS.map((c) => (
                <button
                  type="button"
                  key={c.name}
                  onClick={() => {
                    setColorValue(c.hex);
                    if (!colorName || PRESET_COLORS.some((p) => p.name === colorName)) {
                      setColorName(c.name);
                    }
                  }}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    backgroundColor: c.hex,
                    border: colorValue === c.hex ? '2px solid #000' : '1px solid rgba(0,0,0,0.1)',
                    boxShadow: colorValue === c.hex ? '0 0 0 2px #fff inset' : 'none',
                    padding: 0,
                  }}
                  title={c.name}
                />
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="color"
                value={colorValue}
                onChange={(e) => setColorValue(e.target.value)}
                style={{ width: 44, height: 38, padding: 2, cursor: 'pointer', flexShrink: 0 }}
                title="Custom color picker"
              />
              <input
                type="text"
                placeholder="Color Name (e.g. Yellow, Mustard, Rani Pink)"
                value={colorName}
                onChange={(e) => setColorName(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Color PCS */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label>Color PCS *</label>
              {pcsNum > 0 && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={handleDistributeEvenly}
                  style={{ fontSize: 11, padding: '3px 8px', marginBottom: 4 }}
                >
                  <Sparkles size={12} />
                  <span>Distribute Evenly</span>
                </button>
              )}
            </div>
            <input
              type="number"
              min="1"
              placeholder="e.g. 120"
              value={pcs}
              onChange={(e) => setPcs(e.target.value)}
              required
            />
          </div>

          {/* Size Breakup */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label style={{ margin: 0 }}>Size Breakup *</label>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: isBreakupValid
                    ? 'var(--color-success)'
                    : sizeTotal > pcsNum
                    ? 'var(--color-error)'
                    : 'var(--color-warning)',
                }}
              >
                Sum: {sizeTotal} / {pcsNum || 0} PCS{' '}
                {isBreakupValid ? '✓' : sizeTotal < pcsNum ? `(Pending: ${pcsNum - sizeTotal})` : `(Exceeded: +${sizeTotal - pcsNum})`}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(65px, 1fr))',
                gap: 6,
                background: 'var(--color-surface-muted)',
                padding: 10,
                borderRadius: 'var(--radius-md)',
              }}
            >
              {sizes.map((s, idx) => (
                <div key={s.size} style={{ textAlign: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-muted)' }}>{s.size}</span>
                  <input
                    type="number"
                    min="0"
                    value={s.quantity}
                    onChange={(e) => handleSizeChange(idx, e.target.value)}
                    style={{ textAlign: 'center', padding: '5px 4px', fontSize: 13, marginTop: 2 }}
                  />
                </div>
              ))}
            </div>

            <div style={{ marginTop: 6, display: 'flex', justifyContent: 'flex-end' }}>
              {!showCustomSize ? (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setShowCustomSize(true)}
                  style={{ fontSize: 11 }}
                >
                  + Add Custom Size
                </button>
              ) : (
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    type="text"
                    placeholder="e.g. 4XL"
                    value={customSizeInput}
                    onChange={(e) => setCustomSizeInput(e.target.value)}
                    style={{ width: 80, padding: '4px 6px', fontSize: 12 }}
                  />
                  <button type="button" className="btn-primary btn-sm" onClick={handleAddCustomSize}>
                    Add
                  </button>
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setShowCustomSize(false)}>
                    ✕
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Optional Initial Fabric Entry */}
          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12, marginBottom: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={hasFabric}
                onChange={(e) => setHasFabric(e.target.checked)}
                style={{ width: 'auto', margin: 0 }}
              />
              <span style={{ fontSize: 13, textTransform: 'none', color: 'var(--color-text-main)', fontWeight: 500 }}>
                Record initial fabric receipt for this color
              </span>
            </label>

            {hasFabric && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                  background: 'var(--color-surface-muted)',
                  padding: 10,
                  borderRadius: 'var(--radius-md)',
                }}
              >
                <div>
                  <label>Meter *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="e.g. 120.00"
                    value={fabricMeter}
                    onChange={(e) => setFabricMeter(e.target.value)}
                    required={hasFabric}
                  />
                </div>
                <div>
                  <label>Date *</label>
                  <input
                    type="date"
                    value={fabricDate}
                    onChange={(e) => setFabricDate(e.target.value)}
                    required={hasFabric}
                  />
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label>Remarks</label>
                  <input
                    type="text"
                    placeholder="Optional remarks"
                    value={fabricRemarks}
                    onChange={(e) => setFabricRemarks(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={loading || !isBreakupValid}>
              {loading ? (
                <>
                  <div className="spinner" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Plus size={15} />
                  <span>Add Color</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

