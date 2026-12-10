import { apiClient } from './apiClient';

export type AssignmentRow = { id: number; customerName?: string; name?: string | null; invoiceNo?: string; customerId?: number | null };
export type AssignmentData = { customers: AssignmentRow[]; quotes: AssignmentRow[]; invoices: AssignmentRow[]; units: Array<{ id: number; name: string; code: string }>; counts: { customers: number; quotes: number; invoices: number } };
export function getUnassignedFinance(): Promise<AssignmentData> { return apiClient<AssignmentData>('/finance-assignment/unassigned'); }
export function assignFinance(payload: { customers?: Array<{ customerId: number; businessUnitIds: number[] }>; quotes?: Array<{ documentId: number; businessUnitId: number }>; invoices?: Array<{ documentId: number; businessUnitId: number }> }): Promise<AssignmentData> { return apiClient<AssignmentData>('/finance-assignment', { method: 'POST', body: JSON.stringify(payload) }); }
