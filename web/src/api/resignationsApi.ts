import { apiClient } from './apiClient';

export type ResignationStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'OFFBOARDING_SCHEDULED' | 'COMPLETED';

export interface Resignation {
  id: number;
  employeeId: number;
  resignationDate: string;
  proposedLastWorkingDate: string;
  confirmedLastWorkingDate: string | null;
  reason: string;
  remarks: string | null;
  status: ResignationStatus;
  rejectionReason: string | null;
  completedAt: string | null;
  createdAt: string;
  employee: { id: number; name: string; department: string | null; designation: string | null };
  submittedBy: { id: number; name: string };
  reviewedBy: { id: number; name: string } | null;
}

export function getResignations(): Promise<Resignation[]> {
  return apiClient<Resignation[]>('/resignations');
}

export function createResignation(data: { resignationDate: string; proposedLastWorkingDate: string; reason: string; remarks?: string }): Promise<Resignation> {
  return apiClient<Resignation>('/resignations', { method: 'POST', body: JSON.stringify(data) });
}

export function approveResignation(id: number, data: { confirmedLastWorkingDate: string; handoverEmployeeId?: number; disableAccessImmediately?: boolean }): Promise<Resignation> {
  return apiClient<Resignation>(`/resignations/${id}/approve`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function rejectResignation(id: number, reason: string): Promise<Resignation> {
  return apiClient<Resignation>(`/resignations/${id}/reject`, { method: 'PATCH', body: JSON.stringify({ reason }) });
}

export function withdrawResignation(id: number): Promise<Resignation> {
  return apiClient<Resignation>(`/resignations/${id}/withdraw`, { method: 'PATCH' });
}

export function completeResignationOffboarding(id: number, handoverEmployeeId?: number): Promise<Resignation> {
  return apiClient<Resignation>(`/resignations/${id}/complete-offboarding`, { method: 'PATCH', body: JSON.stringify({ handoverEmployeeId }) });
}
