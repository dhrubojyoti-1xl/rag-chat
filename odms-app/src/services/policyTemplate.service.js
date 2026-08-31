import api from './api.js';

// ─── Super Admin ────────────────────────────────────────────────────────────

export const uploadTemplate = (formData) =>
  api.post('/policy-templates', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });

export const listTemplates = (activeOnly = false) =>
  api.get('/policy-templates', { params: { activeOnly } });

// Ready-made blank PDF with the six named form fields (a working starting point).
export const downloadBlankPdf = () =>
  api.get('/policy-templates/blank-pdf', { responseType: 'blob' });

// Soft delete → archive. Reason required.
export const deleteTemplate = (id, reason) => api.delete(`/policy-templates/${id}`, { data: { reason } });
// Bulk archive — one shared reason, one summary Platform-Admin alert.
export const bulkDeleteTemplates = (ids, reason) => api.post('/policy-templates/bulk/delete', { ids, reason });
export const listArchivedTemplates = () => api.get('/policy-templates', { params: { archived: true } });
export const restoreTemplate = (id) => api.post(`/policy-templates/${id}/restore`);
export const permanentDeleteTemplate = (id, reason) =>
  api.delete(`/policy-templates/${id}/permanent`, { data: { reason } });
// Bulk archive-lifecycle for templates.
export const bulkRestoreTemplates = (ids) => api.post('/policy-templates/bulk/restore', { ids });
export const bulkPermanentDeleteTemplates = (ids, reason) =>
  api.post('/policy-templates/bulk/permanent', { ids, reason });

export const toggleTemplate = (id) => api.patch(`/policy-templates/${id}/toggle`);

// ─── Org: Policy Profile ────────────────────────────────────────────────────

export const getOrgPolicyProfile = () => api.get('/policy-templates/org/profile');

export const saveOrgPolicyProfile = (data) =>
  api.put('/policy-templates/org/profile', data);

export const uploadOrgLogo = (formData) =>
  api.post('/policy-templates/org/logo', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });

export const removeOrgLogo = () => api.delete('/policy-templates/org/logo');

// ─── Generate & Download ────────────────────────────────────────────────────

export const generateDocument = (templateId, data) =>
  api.post(`/policy-templates/${templateId}/generate`, data, {
    responseType: 'blob',
  });

// ─── Preview ────────────────────────────────────────────────────────────────

export const previewTemplate = (id) => api.get(`/policy-templates/${id}/preview`);

// ─── Editor-based template creation (super admin) ───────────────────────────

export const createTemplateFromEditor = (data) =>
  api.post('/policy-templates/from-editor', data);

export const updateTemplateInEditor = (id, data) =>
  api.put(`/policy-templates/${id}/editor`, data);

// ─── Org's Own Policies ──────────────────────────────────────────────────────

export const listOrgPolicies = (params) =>
  api.get('/org-policies', { params });

export const uploadOrgPolicy = (formData) =>
  api.post('/org-policies', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });

// Update an upload-based policy. formData may include name, description, and
// optionally a new `file` to replace the stored one.
export const updateUploadOrgPolicy = (id, formData) =>
  api.put(`/org-policies/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });

export const previewOrgPolicy = (id) =>
  api.get(`/org-policies/${id}/preview`);

// The download endpoint returns TWO shapes depending on how the policy was
// created: upload-based → JSON { url, fileName } (signed S3 URL), editor-
// based → a raw DOCX byte stream. Request as blob so binary bytes survive
// axios's default JSON parse; the caller detects the shape from content-type.
export const downloadOrgPolicy = (id) =>
  api.get(`/org-policies/${id}/download`, { responseType: 'blob' });

// Controlled Delete: a reason is required and recorded in the audit log.
// DELETE now soft-deletes (moves the policy to the Archive).
export const deleteOrgPolicy = (id, reason) =>
  api.delete(`/org-policies/${id}`, { data: { reason } });
// Bulk archive company policies — one shared reason, one summary admin alert.
export const bulkDeleteOrgPolicies = (ids, reason) =>
  api.post('/org-policies/bulk/delete', { ids, reason });

// Archive lifecycle.
export const listArchivedOrgPolicies = (params) =>
  api.get('/org-policies', { params: { ...params, archived: true } });
export const restoreOrgPolicy = (id) =>
  api.post(`/org-policies/${id}/restore`);
export const permanentDeleteOrgPolicy = (id, reason) =>
  api.delete(`/org-policies/${id}/permanent`, { data: { reason } });
// Bulk archive-lifecycle for company policies.
export const bulkRestoreOrgPolicies = (ids) =>
  api.post('/org-policies/bulk/restore', { ids });
export const bulkPermanentDeleteOrgPolicies = (ids, reason) =>
  api.post('/org-policies/bulk/permanent', { ids, reason });

export const createOrgPolicyFromEditor = (data) =>
  api.post('/org-policies/from-editor', data);

// ── Approval workflow ──
export const submitOrgPolicy = (id) =>
  api.post(`/org-policies/${id}/submit`);
export const publishOrgPolicy = (id, departmentIds) =>
  api.post(`/org-policies/${id}/publish`, { departmentIds });
export const rejectOrgPolicy = (id, note) =>
  api.post(`/org-policies/${id}/reject`, { note });

export const updateOrgPolicyInEditor = (id, data) =>
  api.put(`/org-policies/${id}/editor`, data);

// Edit in Office (upload-based DOCX/XLSX policies) — returns the OnlyOffice config.
export const getOrgPolicyOfficeConfig = (id, opts = {}) =>
  api.get(`/org-policies/${id}/office-config`, { params: opts.view ? { mode: 'view' } : {} });
