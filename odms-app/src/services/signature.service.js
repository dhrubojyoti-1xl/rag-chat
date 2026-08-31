import api from './api.js';

const signatureService = {
  uploadSignature: (formData) =>
    api.post('/signatures/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getMySignatures: () => api.get('/signatures/my-signatures'),
  setDefault: (id) => api.put(`/signatures/${id}/default`),
  renameSignature: (id, name) => api.put(`/signatures/${id}/rename`, { name }),
  deleteSignature: (id) => api.delete(`/signatures/${id}`),
  getEligibleSigners: () => api.get('/signatures/eligible-signers'),
  createRequest: (data) => api.post('/signatures/request', data),
  forwardRequest: (requestId, data) => api.put(`/signatures/requests/${requestId}/forward`, data),
  getRequests: (params) => api.get('/signatures/requests', { params }),
  signDocument: (requestId, data) => api.put(`/signatures/requests/${requestId}/sign`, data),
  declineSignature: (requestId, data) => api.put(`/signatures/requests/${requestId}/decline`, data),
  downloadSigned: (requestId) => api.get(`/signatures/requests/${requestId}/download`, { responseType: 'blob' }),
  getDocumentPreview: (requestId) => api.get(`/signatures/requests/${requestId}/document-preview`, { responseType: 'blob' }),
};

export default signatureService;
