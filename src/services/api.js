const API_BASE = '/api';

async function request(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  };

  try {
    const response = await fetch(url, config);
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  } catch (err) {
    console.error(`API Error on ${endpoint}:`, err);
    throw err;
  }
}

export const api = {
  // Programs
  getPrograms: (params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.party) query.append('party', params.party);
    if (params.date) query.append('date', params.date);
    if (params.status) query.append('status', params.status);
    const qs = query.toString();
    return request(`/programs${qs ? `?${qs}` : ''}`);
  },

  getProgramById: (id) => request(`/programs/${id}`),

  createProgram: (programData) =>
    request('/programs', {
      method: 'POST',
      body: JSON.stringify(programData),
    }),

  updateProgram: (id, programData) =>
    request(`/programs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(programData),
    }),

  deleteProgram: (id) =>
    request(`/programs/${id}`, {
      method: 'DELETE',
    }),

  // Add Color to existing Program
  addColorToProgram: (programId, colorData) =>
    request(`/programs/${programId}/colors`, {
      method: 'POST',
      body: JSON.stringify(colorData),
    }),

  // Add Fabric Entry to Color
  addFabricEntry: (colorId, fabricData) =>
    request(`/programs/colors/${colorId}/fabric-entries`, {
      method: 'POST',
      body: JSON.stringify(fabricData),
    }),

  deleteFabricEntry: (id) =>
    request(`/programs/fabric-entries/${id}`, {
      method: 'DELETE',
    }),
};

