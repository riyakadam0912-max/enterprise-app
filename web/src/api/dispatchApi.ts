import { apiClient } from './apiClient';

export type DispatchPreview = { from: string; needsApproval: boolean; reason: string; recipients: string[]; waUrl?: string; whatsappText?: string };
export type DispatchRow = { id: number; status: string; subject?: string | null; fromEmail?: string | null; toEmails: string[]; createdAt: string };
export function getDispatchPreview(type: 'INVOICE' | 'QUOTE', id: number) { return apiClient<DispatchPreview>(`/dispatch/preview?type=${type}&id=${id}`); }
export function sendDispatch(payload: { type: 'INVOICE' | 'QUOTE'; id: number; to: string; subject?: string; message?: string }, requestApproval = false) { return apiClient<DispatchRow>(requestApproval ? '/dispatch/request' : '/dispatch', { method: 'POST', body: JSON.stringify(payload) }); }
export function getDispatchHistory(type: 'INVOICE' | 'QUOTE', id: number) { return apiClient<DispatchRow[]>(`/dispatch?type=${type}&id=${id}`); }
export function getDispatchRequests() { return apiClient<DispatchRow[]>('/dispatch/requests'); }
export function approveDispatch(id: number) { return apiClient<DispatchRow>(`/dispatch/${id}/approve`, { method: 'POST' }); }
export function rejectDispatch(id: number, reason: string) { return apiClient(`/dispatch/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }); }
export function getBusinessUnitProfile(id: number) { return apiClient<Record<string, unknown>>(`/business-units/${id}/profile`); }
export function updateBusinessUnitProfile(id: number, profile: Record<string, unknown>) { return apiClient(`/business-units/${id}/profile`, { method: 'PATCH', body: JSON.stringify(profile) }); }
