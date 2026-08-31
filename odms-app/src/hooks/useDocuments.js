import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { message } from 'antd';
import documentService from '../services/document.service.js';

export const useDocuments = (params = {}) => {
  return useQuery({
    queryKey: ['documents', params],
    queryFn: () => documentService.getAll(params).then(res => res.data.data),
  });
};

export const useDocument = (id) => {
  return useQuery({
    queryKey: ['document', id],
    queryFn: () => documentService.getById(id).then(res => res.data.data),
    enabled: !!id,
  });
};

export const useUploadDocument = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (formData) => documentService.upload(formData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      message.success('Document uploaded successfully.');
    },
    onError: (error) => {
      message.error(error.response?.data?.message || 'Upload failed.');
    },
  });
};

export const useDeleteDocument = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => documentService.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      message.success('Document deleted successfully.');
    },
  });
};
