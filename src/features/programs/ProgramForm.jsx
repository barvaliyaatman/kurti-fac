import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Layers,
  Palette,
  FileText,
  Save,
} from 'lucide-react';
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

function createEmptyColor(defaultName = 'Red', defaultHex = '#EF4444') {
  return {
    id: null,
    tempId: Math.random().toString(36).substr(2, 9),
    colorName: defaultName,
    colorValue: defaultHex,
    pcs: '',
    sizes: DEFAULT_SIZES.map((sz) => ({ size: sz, quantity: 0 })),
    fabricEntries: [],
  };
}

export default function ProgramForm({ programId, onCancel, onSuccess }) {
  const isEdit = Boolean(programId);

  const [designNo, setDesignNo] = useState('');
  const [programDate, setProgramDate] = useState(new Date().toISOString().split('T')[0]);
  const [partyName, setPartyName] = useState('');
  const [remarks, setRemarks] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [colors, setColors] = useState([createEmptyColor('Red', '#EF4444')]);

  const [initialLoading, setInitialLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Load existing program if editing
  useEffect(() => {
    if (!programId) return;

    let isMounted = true;
    async function loadProgram() {
      try {
        setInitialLoading(true);
        const res = await api.getProgramById(programId);
        const data = res.data;
        if (!isMounted) return;

        setDesignNo(data.design_no);
        setProgramDate(data.program_date);
        setPartyName(data.party_name || '');
        setRemarks(data.remarks || '');
        setStatus(data.status || 'ACTIVE');

        if (data.colors && data.colors.length > 0) {
          setColors(
            data.colors.map((c) => ({
              id: c.id,
              tempId: `color-${c.id}`,
              colorName: c.color_name,
              colorValue: c.color_value || '#2563EB',
              pcs: c.pcs.toString(),
              sizes:
                c.size_breakup && c.size_breakup.length > 0
                  ? c.size_breakup.map((s) => ({
                      size: s.size,
                      quantity: s.quantity,
                    }))
                  : DEFAULT_SIZES.map((sz) => ({ size: sz, quantity: 0 })),
              fabricEntries: (c.fabric_entries || []).map((fe) => ({
                id: fe.id,
                receivedMeter: fe.received_meter,
                entryDate: fe.entry_date,
                remarks: fe.remarks || '',
              })),
            }))
          );
        }
      } catch (err) {
        if (isMounted) setFormError(err.message || 'Failed to load program');
      } finally {
        if (isMounted) setInitialLoading(false);
      }
    }

    loadProgram();
    return () => {
      isMounted = false;
    };
  }, [programId]);

  // Overall Calculated Total PCS
  const totalDesignPcs = colors.reduce((acc, c) => acc + (parseInt(c.pcs, 10) || 0), 0);

  // Add Color
  const handleAddColor = () => {
    const nextPreset = PRESET_COLORS[colors.length % PRESET_COLORS.length];
    setColors([...colors, createEmptyColor(nextPreset.name, nextPreset.hex)]);
  };

  // Remove Color
  const handleRemoveColor = (index) => {
    if (colors.length <= 1) {
      alert('A Program must contain at least one color.');
      return;
    }
    const updated = colors.filter((_, i) => i !== index);
    setColors(updated);
  };

  // Color property change
  const handleColorChange = (index, field, value) => {
    const updated = [...colors];
    updated[index] = { ...updated[index], [field]: value };
    setColors(updated);
  };

  // Size quantity change
  const handleSizeChange = (colorIndex, sizeIndex, value) => {
    const qty = parseInt(value, 10);
    const updated = [...colors];
    const newSizes = [...updated[colorIndex].sizes];
    newSizes[sizeIndex] = {
      ...newSizes[sizeIndex],
      quantity: isNaN(qty) ? 0 : Math.max(0, qty),
    };
    updated[colorIndex] = { ...updated[colorIndex], sizes: newSizes };
    setColors(updated);
  };

  // Add Custom Size to a specific color
  const handleAddCustomSizeToColor = (colorIndex, sizeName) => {
    const name = sizeName.trim().toUpperCase();
    if (!name) return;
    const updated = [...colors];
    if (updated[colorIndex].sizes.some((s) => s.size === name)) {
      alert(`Size ${name} already exists for this color.`);
      return;
    }
    updated[colorIndex].sizes = [
      ...updated[colorIndex].sizes,
      { size: name, quantity: 0 },
    ];
    setColors(updated);
  };

  // Distribute Evenly suggestion helper for a color
  const handleDistributeEvenly = (colorIndex) => {
    const c = colors[colorIndex];
    const pcsNum = parseInt(c.pcs, 10) || 0;
    if (pcsNum <= 0 || c.sizes.length === 0) return;

    const count = c.sizes.length;
    const base = Math.floor(pcsNum / count);
    const remainder = pcsNum % count;

    const distributed = c.sizes.map((s, idx) => ({
      ...s,
      quantity: base + (idx < remainder ? 1 : 0),
    }));

    const updated = [...colors];
    updated[colorIndex] = { ...updated[colorIndex], sizes: distributed };
    setColors(updated);
  };

  // Fabric entry handlers inside color
  const handleAddFabricRow = (colorIndex) => {
    const updated = [...colors];
    const entries = updated[colorIndex].fabricEntries || [];
    updated[colorIndex].fabricEntries = [
      ...entries,
      {
        id: null,
        receivedMeter: '',
        entryDate: new Date().toISOString().split('T')[0],
        remarks: '',
      },
    ];
    setColors(updated);
  };

  const handleFabricFieldChange = (colorIndex, fabricIndex, field, value) => {
    const updated = [...colors];
    const entries = [...updated[colorIndex].fabricEntries];
    entries[fabricIndex] = { ...entries[fabricIndex], [field]: value };
    updated[colorIndex].fabricEntries = entries;
    setColors(updated);
  };

  const handleRemoveFabricRow = (colorIndex, fabricIndex) => {
    const updated = [...colors];
    const entries = updated[colorIndex].fabricEntries.filter((_, i) => i !== fabricIndex);
    updated[colorIndex].fabricEntries = entries;
    setColors(updated);
  };

  // Form Submission
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    // Validations
    if (!designNo.trim()) {
      setFormError('Design No. is required');
      return;
    }
    if (!programDate) {
      setFormError('Program Date is required');
      return;
    }
    if (colors.length === 0) {
      setFormError('At least one Color is required');
      return;
    }

    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      if (!c.colorName.trim()) {
        setFormError(`Color #${i + 1} must have a name.`);
        return;
      }
      const pcsNum = parseInt(c.pcs, 10);
      if (isNaN(pcsNum) || pcsNum <= 0) {
        setFormError(`Color "${c.colorName}" must have valid PCS greater than 0.`);
        return;
      }

      const sizeSum = c.sizes.reduce((acc, s) => acc + (parseInt(s.quantity, 10) || 0), 0);
      if (sizeSum !== pcsNum) {
        setFormError(
          `Size breakup total (${sizeSum}) must equal Color PCS (${pcsNum}) for "${c.colorName}".`
        );
        return;
      }

      if (c.fabricEntries) {
        for (const fe of c.fabricEntries) {
          if (fe.receivedMeter !== '' && fe.receivedMeter !== undefined) {
            const meter = parseFloat(fe.receivedMeter);
            if (isNaN(meter) || meter <= 0) {
              setFormError(`Fabric meter must be greater than 0 for "${c.colorName}".`);
              return;
            }
            if (!fe.entryDate) {
              setFormError(`Fabric entry date is required for "${c.colorName}".`);
              return;
            }
          }
        }
      }
    }

    const payload = {
      designNo: designNo.trim(),
      programDate,
      partyName: partyName.trim() || undefined,
      remarks: remarks.trim() || undefined,
      status,
      colors: colors.map((c) => ({
        id: c.id,
        colorName: c.colorName.trim(),
        colorValue: c.colorValue || '#2563EB',
        pcs: parseInt(c.pcs, 10),
        sizes: c.sizes.map((s) => ({
          size: s.size,
          quantity: parseInt(s.quantity, 10) || 0,
        })),
        fabricEntries: (c.fabricEntries || [])
          .filter((fe) => fe.receivedMeter && parseFloat(fe.receivedMeter) > 0)
          .map((fe) => ({
            id: fe.id,
            receivedMeter: parseFloat(fe.receivedMeter),
            entryDate: fe.entryDate,
            remarks: fe.remarks ? fe.remarks.trim() : undefined,
          })),
      })),
    };

    setSubmitting(true);
    try {
      if (isEdit) {
        await api.updateProgram(programId, payload);
      } else {
        await api.createProgram(payload);
      }
      onSuccess();
    } catch (err) {
      setFormError(err.message || 'Failed to save program');
    } finally {
      setSubmitting(false);
    }
  };

  if (initialLoading) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div className="spinner spinner-dark" style={{ width: 24, height: 24, margin: '0 auto 12px' }} />
        <p style={{ color: 'var(--color-text-muted)', fontSize: 13 }}>Loading program details...</p>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', paddingBottom: 60 }}>
      {/* Top Bar */}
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
        <button className="btn-secondary btn-sm" onClick={onCancel} disabled={submitting}>
          <ArrowLeft size={15} />
          <span>Back to List</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              padding: '6px 12px',
              backgroundColor: 'var(--color-primary-light)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid #bfdbfe',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 700, color: '#1e40af', textTransform: 'uppercase' }}>
              Design Total:
            </span>
            <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-primary)' }}>
              {totalDesignPcs} PCS
            </span>
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={handleSubmit}
            disabled={submitting}
            style={{ minWidth: 120 }}
          >
            {submitting ? (
              <>
                <div className="spinner" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save size={15} />
                <span>{isEdit ? 'Update Program' : 'Save Program'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {formError && (
        <div
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--color-error-light)',
            color: 'var(--color-error)',
            borderRadius: 'var(--radius-md)',
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            border: '1px solid #fecaca',
          }}
        >
          <AlertCircle size={17} style={{ flexShrink: 0 }} />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* Section 1: Program Header Details */}
        <div className="card" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <FileText size={16} color="var(--color-primary)" />
            Program Information
          </h2>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 12,
            }}
          >
            <div>
              <label>Design No. *</label>
              <input
                type="text"
                placeholder="e.g. 2066, 2070-A"
                value={designNo}
                onChange={(e) => setDesignNo(e.target.value)}
                required
              />
            </div>

            <div>
              <label>Program Date *</label>
              <input
                type="date"
                value={programDate}
                onChange={(e) => setProgramDate(e.target.value)}
                required
              />
            </div>

            <div>
              <label>Party Name (Optional)</label>
              <input
                type="text"
                placeholder="e.g. ABC Retailers"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
              />
            </div>

            <div>
              <label>Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="DRAFT">DRAFT</option>
                <option value="COMPLETED">COMPLETED</option>
              </select>
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <label>Remarks / Notes (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Special festive collection batch"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Section 2: Colors Management Inside Program */}
        <div style={{ marginBottom: 16 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <div>
              <h2
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Palette size={16} color="var(--color-primary)" />
                Colors & Size Breakup ({colors.length})
              </h2>
              <span style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
                Each color has independent PCS, size breakup, and fabric receipts.
              </span>
            </div>

            <button type="button" className="btn-secondary btn-sm" onClick={handleAddColor}>
              <Plus size={14} />
              <span>+ Add Color</span>
            </button>
          </div>

          {/* Color Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {colors.map((c, colorIdx) => {
              const pcsNum = parseInt(c.pcs, 10) || 0;
              const sizeSum = c.sizes.reduce(
                (acc, s) => acc + (parseInt(s.quantity, 10) || 0),
                0
              );
              const isMatch = pcsNum > 0 && sizeSum === pcsNum;
              const fabricSum = (c.fabricEntries || []).reduce(
                (acc, f) => acc + (parseFloat(f.receivedMeter) || 0),
                0
              );

              return (
                <div
                  key={c.tempId || c.id}
                  className="card"
                  style={{
                    borderLeft: `4px solid ${c.colorValue || '#2563EB'}`,
                    padding: 14,
                  }}
                >
                  {/* Color Header & Controls */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      flexWrap: 'wrap',
                      gap: 8,
                      marginBottom: 12,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 220 }}>
                      <input
                        type="color"
                        value={c.colorValue}
                        onChange={(e) => handleColorChange(colorIdx, 'colorValue', e.target.value)}
                        style={{
                          width: 34,
                          height: 34,
                          padding: 1,
                          cursor: 'pointer',
                          flexShrink: 0,
                          borderRadius: 6,
                        }}
                        title="Pick visual color swatch"
                      />
                      <input
                        type="text"
                        placeholder="Color Name (e.g. Red)"
                        value={c.colorName}
                        onChange={(e) => handleColorChange(colorIdx, 'colorName', e.target.value)}
                        style={{ fontWeight: 600, fontSize: 14 }}
                        required
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 110 }}>
                        <input
                          type="number"
                          min="1"
                          placeholder="PCS (e.g. 150)"
                          value={c.pcs}
                          onChange={(e) => handleColorChange(colorIdx, 'pcs', e.target.value)}
                          style={{
                            fontWeight: 700,
                            textAlign: 'right',
                            borderColor: !isMatch && pcsNum > 0 ? 'var(--color-warning)' : undefined,
                          }}
                          required
                        />
                      </div>

                      {colors.length > 1 && (
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          onClick={() => handleRemoveColor(colorIdx)}
                          title="Remove Color"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Swatches Quick Selection */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 12 }}>
                    {PRESET_COLORS.map((p) => (
                      <button
                        type="button"
                        key={p.name}
                        onClick={() => {
                          const updated = [...colors];
                          updated[colorIdx] = {
                            ...updated[colorIdx],
                            colorValue: p.hex,
                            colorName: p.name,
                          };
                          setColors(updated);
                        }}
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          backgroundColor: p.hex,
                          border: c.colorValue === p.hex ? '2px solid #000' : '1px solid rgba(0,0,0,0.15)',
                          padding: 0,
                        }}
                        title={p.name}
                      />
                    ))}
                  </div>

                  {/* Size Breakup Subsection */}
                  <div
                    style={{
                      backgroundColor: 'var(--color-surface-muted)',
                      borderRadius: 'var(--radius-md)',
                      padding: 10,
                      marginBottom: 12,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                        marginBottom: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>
                          Size Breakup:
                        </span>
                        {pcsNum > 0 && (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => handleDistributeEvenly(colorIdx)}
                            style={{ fontSize: 11, padding: '2px 6px' }}
                            title="Distribute PCS evenly across sizes as a suggestion"
                          >
                            <Sparkles size={11} />
                            <span>Distribute Evenly</span>
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {isMatch ? (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: 'var(--color-success)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                          >
                            <CheckCircle2 size={13} />
                            Matches ({sizeSum} PCS)
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: sizeSum > pcsNum ? 'var(--color-error)' : 'var(--color-warning)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                          >
                            <AlertCircle size={13} />
                            Sum: {sizeSum} / {pcsNum || 0} PCS (
                            {sizeSum < pcsNum ? `Pending: ${pcsNum - sizeSum}` : `Exceeded: +${sizeSum - pcsNum}`})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Size Inputs Grid */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(58px, 1fr))',
                        gap: 6,
                      }}
                    >
                      {c.sizes.map((s, sIdx) => (
                        <div key={s.size} style={{ textAlign: 'center' }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: 'var(--color-text-muted)',
                            }}
                          >
                            {s.size}
                          </span>
                          <input
                            type="number"
                            min="0"
                            value={s.quantity}
                            onChange={(e) => handleSizeChange(colorIdx, sIdx, e.target.value)}
                            style={{
                              textAlign: 'center',
                              padding: '5px 2px',
                              fontSize: 13,
                              marginTop: 2,
                            }}
                          />
                        </div>
                      ))}
                    </div>

                    {/* Add Custom Size Button */}
                    <div style={{ marginTop: 6, textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => {
                          const custom = prompt('Enter size name (e.g. S, 4XL, 5XL):');
                          if (custom) handleAddCustomSizeToColor(colorIdx, custom);
                        }}
                        style={{ fontSize: 11, color: 'var(--color-primary)', fontWeight: 600 }}
                      >
                        + Add Custom Size
                      </button>
                    </div>
                  </div>

                  {/* Fabric Receipts Subsection */}
                  <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 10 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>
                          Fabric Receipts ({c.fabricEntries ? c.fabricEntries.length : 0})
                        </span>
                        {fabricSum > 0 && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: 'var(--color-primary)',
                              backgroundColor: 'var(--color-primary-light)',
                              padding: '1px 6px',
                              borderRadius: 4,
                            }}
                          >
                            Total: {fabricSum.toFixed(2)} m
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => handleAddFabricRow(colorIdx)}
                        style={{ fontSize: 11, padding: '3px 8px' }}
                      >
                        <Plus size={12} />
                        <span>Add Fabric Entry</span>
                      </button>
                    </div>

                    {(!c.fabricEntries || c.fabricEntries.length === 0) ? (
                      <p style={{ fontSize: 12, color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                        No fabric receipts entered for this color yet. (Can also be added later)
                      </p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {c.fabricEntries.map((fe, feIdx) => (
                          <div
                            key={fe.id || feIdx}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '100px 130px 1fr 32px',
                              gap: 6,
                              alignItems: 'center',
                            }}
                          >
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              placeholder="Meter (e.g. 100)"
                              value={fe.receivedMeter}
                              onChange={(e) =>
                                handleFabricFieldChange(colorIdx, feIdx, 'receivedMeter', e.target.value)
                              }
                              style={{ padding: '6px 8px', fontSize: 12 }}
                              required
                            />
                            <input
                              type="date"
                              value={fe.entryDate}
                              onChange={(e) =>
                                handleFabricFieldChange(colorIdx, feIdx, 'entryDate', e.target.value)
                              }
                              style={{ padding: '6px 8px', fontSize: 12 }}
                              required
                            />
                            <input
                              type="text"
                              placeholder="Remarks (optional, e.g. Lot A)"
                              value={fe.remarks}
                              onChange={(e) =>
                                handleFabricFieldChange(colorIdx, feIdx, 'remarks', e.target.value)
                              }
                              style={{ padding: '6px 8px', fontSize: 12 }}
                            />
                            <button
                              type="button"
                              className="btn-danger btn-sm"
                              onClick={() => handleRemoveFabricRow(colorIdx, feIdx)}
                              style={{ padding: 6 }}
                              title="Delete row"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-surface)',
            padding: 12,
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>
              Total Design: <strong style={{ color: 'var(--color-primary)' }}>{totalDesignPcs} PCS</strong>
            </span>

            <button type="submit" className="btn-primary" disabled={submitting} style={{ minWidth: 130 }}>
              {submitting ? (
                <>
                  <div className="spinner" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save size={15} />
                  <span>{isEdit ? 'Update Program' : 'Save Program'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

