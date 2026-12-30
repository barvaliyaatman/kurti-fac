/**
 * Pure Global Search & Smart Dashboard helpers for Fabric Management.
 * Reuses canonical Supabase records loaded through existing services —
 * zero duplicate stock logic, zero fake/demo data, strict role filtering.
 */

export const GLOBAL_SEARCH_HISTORY_KEY = 'fm_global_search_history_v1';
export const MAX_SEARCH_HISTORY = 5;

const round3 = (n) => Number(Number(n || 0).toFixed(3));

function safeStorage(storage) {
  if (storage) return storage;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadSearchHistory(storage = null) {
  const store = safeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(GLOBAL_SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => typeof x === 'string' && x.trim().length > 0)
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

export function saveSearchHistoryItem(rawQuery, storage = null) {
  const q = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!q) return loadSearchHistory(storage);
  const store = safeStorage(storage);
  const existing = loadSearchHistory(store);
  const lower = q.toLowerCase();
  const next = [q, ...existing.filter((item) => item.toLowerCase() !== lower)].slice(
    0,
    MAX_SEARCH_HISTORY
  );
  if (store) {
    try {
      store.setItem(GLOBAL_SEARCH_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function clearSearchHistory(storage = null) {
  const store = safeStorage(storage);
  if (store) {
    try {
      store.removeItem(GLOBAL_SEARCH_HISTORY_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}

function getDesignScore(program, q) {
  const code = String(program?.program_code || '').trim().toLowerCase();
  const party = String(program?.party_name || '').trim().toLowerCase();
  if (code === q) return 100;
  if (code.startsWith(q)) return 85;
  if (code.includes(q)) return 70;
  if (party === q) return 55;
  if (party.startsWith(q)) return 45;
  if (party.includes(q)) return 30;
  return 0;
}

/**
 * Searches real loaded records across:
 *  - Design Number (highest priority)
 *  - Party Name
 *  - Color Name / Color Number
 *  - Supplier Name (ADMIN / OWNER only)
 *  - Fabric Type (ADMIN / OWNER only)
 *  - Bill Number (ADMIN / OWNER only)
 */
export function searchFactoryEntities(
  rawQuery,
  {
    programs = [],
    programColors = [],
    fabricReceipts = [],
    godownRows = [],
    canViewFabric = false,
  } = {}
) {
  const q = typeof rawQuery === 'string' ? rawQuery.trim().toLowerCase() : '';
  if (!q) {
    return {
      query: '',
      totalCount: 0,
      designs: [],
      colors: [],
      bills: [],
      fabrics: [],
    };
  }

  const activePrograms = Array.isArray(programs) ? programs : [];
  const programMap = new Map(activePrograms.map((p) => [p.id, p]));
  const colorCountMap = new Map();
  for (const c of programColors || []) {
    if (!c?.program_id || !programMap.has(c.program_id)) continue;
    colorCountMap.set(c.program_id, (colorCountMap.get(c.program_id) || 0) + 1);
  }

  // 1. Designs (Design Number highest priority, then Party Name)
  const designs = activePrograms
    .map((p) => {
      const score = getDesignScore(p, q);
      if (score <= 0) return null;
      const codeMatch = String(p.program_code || '').toLowerCase().includes(q);
      return {
        id: `design-${p.id}`,
        category: 'DESIGN',
        program_id: p.id,
        program_code: p.program_code || '',
        party_name: p.party_name || '',
        main_fabric_type: p.main_fabric_type || '',
        color_count: colorCountMap.get(p.id) || 0,
        match_field: codeMatch ? 'Design Number' : 'Party Name',
        score,
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
      b.score - a.score ||
      a.program_code.localeCompare(b.program_code, undefined, { numeric: true })
    )
    .slice(0, 12);

  // 2. Colors (Color Number & Color Name)
  const colors = [];
  for (const c of programColors || []) {
    const p = programMap.get(c?.program_id);
    if (!p) continue;
    const no = String(c.color_no || '').trim().toLowerCase();
    const name = String(c.color_name || '').trim().toLowerCase();
    const score = no === q ? 90 : no.startsWith(q) ? 75 : name.startsWith(q) ? 65 : (no.includes(q) || name.includes(q)) ? 50 : 0;
    if (score <= 0) continue;
    colors.push({
      id: `color-${c.id}`,
      category: 'COLOR',
      program_id: p.id,
      program_code: p.program_code || '',
      party_name: p.party_name || '',
      color_no: c.color_no || '',
      color_name: c.color_name || '',
      score,
    });
  }
  colors.sort((a, b) =>
    b.score - a.score ||
    a.program_code.localeCompare(b.program_code, undefined, { numeric: true }) ||
    a.color_name.localeCompare(b.color_name)
  );
  const topColors = colors.slice(0, 10);

  // 3. Bills & Suppliers (ADMIN / OWNER only)
  const billsMap = new Map();
  if (canViewFabric) {
    for (const r of fabricReceipts || []) {
      if (!r) continue;
      const billNo = String(r.bill_number || '').trim();
      const supplier = String(r.supplier_name || '').trim();
      const billLower = billNo.toLowerCase();
      const supLower = supplier.toLowerCase();
      const billMatch = billLower.includes(q);
      const supMatch = supLower.includes(q);
      if (!billMatch && !supMatch) continue;

      const key = `${supLower}::${billLower}`;
      if (!billsMap.has(key)) {
        const linkedProgram = r.program_id ? programMap.get(r.program_id) : null;
        billsMap.set(key, {
          id: `bill-${key}`,
          category: 'BILL',
          bill_number: billNo,
          supplier_name: supplier,
          receipt_date: r.bill_date || r.receipt_date || '',
          total_meters: 0,
          entry_count: 0,
          program_id: linkedProgram?.id || null,
          program_code: linkedProgram?.program_code || r.program_code || '',
          match_field: billMatch ? 'Bill Number' : 'Supplier Name',
          score: billLower === q ? 88 : billMatch ? 72 : 52,
        });
      }
      const entry = billsMap.get(key);
      entry.total_meters = round3(entry.total_meters + Number(r.meter_qty || 0));
      entry.entry_count += 1;
      if (!entry.program_id && r.program_id && programMap.has(r.program_id)) {
        entry.program_id = r.program_id;
        entry.program_code = programMap.get(r.program_id)?.program_code || '';
      }
    }
  }
  const bills = [...billsMap.values()]
    .sort((a, b) => b.score - a.score || (b.receipt_date || '').localeCompare(a.receipt_date || ''))
    .slice(0, 10);

  // 4. Fabric Types (ADMIN / OWNER only)
  const fabricMap = new Map();
  if (canViewFabric) {
    const pushFabric = (programId, fabricType, receivedM, availableM) => {
      const ft = String(fabricType || '').trim();
      if (!ft || !ft.toLowerCase().includes(q)) return;
      const p = programId ? programMap.get(programId) : null;
      const key = `${programId || 'pending'}::${ft.toLowerCase()}`;
      if (!fabricMap.has(key)) {
        fabricMap.set(key, {
          id: `fabric-${key}`,
          category: 'FABRIC',
          program_id: p?.id || null,
          program_code: p?.program_code || '',
          party_name: p?.party_name || '',
          fabric_type: ft,
          received_meters: 0,
          available_meters: 0,
          score: ft.toLowerCase() === q ? 82 : ft.toLowerCase().startsWith(q) ? 68 : 50,
        });
      }
      const item = fabricMap.get(key);
      item.received_meters = round3(item.received_meters + Number(receivedM || 0));
      item.available_meters = round3(item.available_meters + Number(availableM || 0));
    };

    for (const r of fabricReceipts || []) {
      pushFabric(r?.program_id || null, r?.fabric_type, r?.meter_qty || 0, 0);
    }
    for (const g of godownRows || []) {
      const avail =
        Number(g?.general_meters ?? 0) +
        Number(g?.neck_meters ?? 0) +
        Number(g?.dupatta_meters ?? 0);
      pushFabric(g?.program_id || null, g?.fabric_type, 0, avail);
    }
  }
  const fabrics = [...fabricMap.values()]
    .sort((a, b) =>
      b.score - a.score ||
      (a.program_code || 'zzz').localeCompare(b.program_code || 'zzz', undefined, { numeric: true })
    )
    .slice(0, 10);

  return {
    query: rawQuery.trim(),
    totalCount: designs.length + topColors.length + bills.length + fabrics.length,
    designs,
    colors: topColors,
    bills,
    fabrics,
  };
}

/**
 * Computes Smart Dashboard metrics, Recently Updated Designs, and chronological Recent Activity
 * strictly from real database records (zero fake/hardcoded stats).
 */
export function buildSmartDashboardMetrics({
  programs = [],
  programColors = [],
  fabricReceipts = [],
  godownRows = [],
  pendingNotes = [],
  issues = [],
  canViewFabric = false,
} = {}) {
  const activePrograms = Array.isArray(programs) ? programs : [];
  const activeIds = new Set(activePrograms.map((p) => p.id));
  const programMap = new Map(activePrograms.map((p) => [p.id, p]));

  const colorCountByProgram = new Map();
  let totalColors = 0;
  for (const c of programColors || []) {
    if (!c?.program_id || !activeIds.has(c.program_id)) continue;
    totalColors += 1;
    colorCountByProgram.set(c.program_id, (colorCountByProgram.get(c.program_id) || 0) + 1);
  }

  let totalFabricReceivedMeters = 0;
  let fabricReceiptCount = 0;
  let pendingFabricReceiptCount = 0;
  if (canViewFabric) {
    for (const r of fabricReceipts || []) {
      if (!r) continue;
      fabricReceiptCount += 1;
      totalFabricReceivedMeters += Number(r.meter_qty || 0);
      if (r.status === 'PENDING') pendingFabricReceiptCount += 1;
    }
  }

  let availableGodownMeters = 0;
  const stockPrograms = new Set();
  if (canViewFabric) {
    for (const g of godownRows || []) {
      if (!g?.program_id || !activeIds.has(g.program_id)) continue;
      const m =
        Number(g.general_meters ?? 0) +
        Number(g.neck_meters ?? 0) +
        Number(g.dupatta_meters ?? 0);
      if (m > 0) {
        availableGodownMeters += m;
        stockPrograms.add(g.program_id);
      }
    }
  }

  const activePendingNotes = canViewFabric
    ? (pendingNotes || []).filter((n) => n && n.status !== 'COMPLETED')
    : [];

  // Recently Updated Designs (compact Design Overview)
  const recentlyUpdatedDesigns = [...activePrograms]
    .sort((a, b) => {
      const ta = String(a.updated_at || a.created_at || a.program_date || '');
      const tb = String(b.updated_at || b.created_at || b.program_date || '');
      return tb.localeCompare(ta) || String(a.program_code || '').localeCompare(String(b.program_code || ''), undefined, { numeric: true });
    })
    .map((p) => ({
      program_id: p.id,
      program_code: p.program_code || '',
      party_name: p.party_name || '',
      color_count: colorCountByProgram.get(p.id) || 0,
      has_stock: stockPrograms.has(p.id),
      updated_at: p.updated_at || p.created_at || p.program_date || '',
    }));

  // Combined Real Recent Activity Feed
  const activities = [];
  for (const p of activePrograms) {
    const createdAt = p.created_at || p.program_date || '';
    const updatedAt = p.updated_at || '';
    const wasUpdated =
      updatedAt &&
      createdAt &&
      updatedAt.slice(0, 16) !== createdAt.slice(0, 16) &&
      updatedAt > createdAt;
    activities.push({
      id: `prog-${p.id}`,
      type: wasUpdated ? 'DESIGN_UPDATED' : 'DESIGN_CREATED',
      title: wasUpdated ? `Design ${p.program_code} updated` : `Design ${p.program_code} created`,
      subtitle: p.party_name || `${colorCountByProgram.get(p.id) || 0} Colors`,
      date: wasUpdated ? updatedAt : createdAt,
      userName: '',
      badge: wasUpdated ? 'Updated' : 'New Design',
      tone: wasUpdated ? 'violet' : 'indigo',
      program_id: p.id,
      value: '',
    });
  }

  if (canViewFabric) {
    for (const r of fabricReceipts || []) {
      const p = r?.program_id ? programMap.get(r.program_id) : null;
      activities.push({
        id: `rcpt-${r.id}`,
        type: 'FABRIC_ADDED',
        title: `${r.fabric_type || 'Fabric'} received${p ? ` · ${p.program_code}` : ''}`,
        subtitle: `Bill ${r.bill_number || '—'} · ${r.supplier_name || '—'}`,
        date: r.created_at || r.receipt_date || '',
        userName: r.created_by_name || '',
        badge: 'Fabric',
        tone: 'teal',
        program_id: p?.id || null,
        value: `${round3(r.meter_qty || 0)} m`,
      });
    }

    for (const n of activePendingNotes) {
      activities.push({
        id: `note-${n.id}`,
        type: 'PENDING_NOTE',
        title: `Pending: ${n.fabric_type}${n.program_code ? ` · ${n.program_code}` : ''}`,
        subtitle: n.pending_details || '',
        date: n.updated_at || n.created_at || '',
        userName: n.created_by_name || '',
        badge: 'Pending Note',
        tone: 'amber',
        program_id: n.program_id || null,
        value: '',
      });
    }

    for (const i of issues || []) {
      const isDup = i.material_type === 'DUPATTA';
      const dest = i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery';
      activities.push({
        id: `issue-${i.id}`,
        type: 'MATERIAL_ISSUE',
        title: `${isDup ? 'Dupatta' : 'Neck'} issued · ${i.program_code || ''}`,
        subtitle: `${i.color_name || '—'} → ${dest}`,
        date: i.created_at || i.issue_date || '',
        userName: i.created_by_name || '',
        badge: isDup ? 'Dupatta' : 'Neck',
        tone: isDup ? 'teal' : 'indigo',
        program_id: i.program_id || null,
        value: `${round3(i.meter_qty || 0)} m`,
      });
    }
  }

  activities.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  return {
    totalDesigns: activePrograms.length,
    totalColors,
    totalFabricReceivedMeters: round3(totalFabricReceivedMeters),
    fabricReceiptCount,
    pendingFabricReceiptCount,
    activePendingNotesCount: activePendingNotes.length,
    availableGodownMeters: round3(availableGodownMeters),
    recentlyUpdatedDesigns,
    recentActivities: activities.slice(0, 8),
  };
}
