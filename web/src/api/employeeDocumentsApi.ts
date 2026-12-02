import { apiClient } from './apiClient';

export type EmployeeDocumentType = 'AADHAAR_FRONT' | 'AADHAAR_BACK' | 'PAN_CARD' | 'BANK_PASSBOOK' | 'PREVIOUS_COMPANY_OFFER_LETTER' | 'CERTIFICATE';
export type EmployeeDocumentStatus = 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED';

export interface EmployeeDocument {
  id: number;
  employeeId: number;
  documentType: EmployeeDocumentType;
  status: EmployeeDocumentStatus;
  version: number;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  employee: { id: number; name: string; department: string | null; designation: string | null };
  file: { id: number; originalName: string; mimeType: string; size: number; createdAt: string };
  submittedBy: { id: number; name: string };
  reviewedBy: { id: number; name: string } | null;
  previewUrl: string;
  downloadUrl: string;
}

export function getEmployeeDocuments(employeeId?: number) {
  return apiClient<EmployeeDocument[]>(`/employee-documents${employeeId ? `?employeeId=${employeeId}` : ''}`);
}

export function getEmployeeDocumentReviewQueue() {
  return apiClient<EmployeeDocument[]>('/employee-documents/review-queue');
}

export function uploadEmployeeDocument(file: File, documentType: EmployeeDocumentType, employeeId?: number) {
  const data = new FormData();
  data.append('file', file);
  data.append('documentType', documentType);
  if (employeeId) data.append('employeeId', String(employeeId));
  return apiClient<EmployeeDocument>('/employee-documents/upload', { method: 'POST', body: data });
}

export function approveEmployeeDocument(id: number) {
  return apiClient<EmployeeDocument>(`/employee-documents/${id}/approve`, { method: 'PATCH' });
}

export function rejectEmployeeDocument(id: number, reason: string) {
  return apiClient<EmployeeDocument>(`/employee-documents/${id}/reject`, { method: 'PATCH', body: JSON.stringify({ reason }) });
}
