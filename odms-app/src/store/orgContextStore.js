import { create } from 'zustand';

// Load persisted org from localStorage
const getPersistedOrg = () => {
  try {
    const stored = localStorage.getItem('selectedOrg');
    if (stored) {
      const org = JSON.parse(stored);
      return { selectedOrgId: org.id || null, selectedOrg: org };
    }
  } catch {
    // ignore parse errors
  }
  return { selectedOrgId: null, selectedOrg: null };
};

const persisted = getPersistedOrg();

export const useOrgContextStore = create((set) => ({
  // null means "Platform Overview" (no specific org selected)
  selectedOrgId: persisted.selectedOrgId,
  selectedOrg: persisted.selectedOrg,
  orgList: [], // all orgs for the switcher dropdown

  setSelectedOrg: (org) => {
    if (org?.id) {
      localStorage.setItem('selectedOrg', JSON.stringify({ id: org.id, name: org.name, slug: org.slug }));
    } else {
      localStorage.removeItem('selectedOrg');
    }
    set({
      selectedOrgId: org?.id || null,
      selectedOrg: org || null,
    });
  },

  clearSelectedOrg: () => {
    localStorage.removeItem('selectedOrg');
    set({
      selectedOrgId: null,
      selectedOrg: null,
    });
  },

  setOrgList: (orgs) => set({ orgList: orgs }),
}));
