'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, FileImage, Upload, XCircle } from 'lucide-react';
import { getEmployees } from '@/api/employeesApi';
import {
  approveEmployeeDocument,
  EmployeeDocument,
  EmployeeDocumentType,
  getEmployeeDocumentReviewQueue,
  getEmployeeDocuments,
  rejectEmployeeDocument,
  uploadEmployeeDocument,
} from '@/api/employeeDocumentsApi';
import { useAuthSession } from '@/stores/auth-store';
import { getErrorMessage, reportError } from '@/lib/error-handling';

const CHECKLIST: Array<{ type: EmployeeDocumentType; label: string; required: boolean }> = [
  { type: 'AADHAAR_FRONT', label: 'Aadhaar Card — Front', required: true },
  { type: 'AADHAAR_BACK', label: 'Aadhaar Card — Back', required: true },
  { type: 'PAN_CARD', label: 'PAN Card', required: true },
  { type: 'BANK_PASSBOOK', label: 'Bank Passbook', required: true },
  { type: 'PREVIOUS_COMPANY_OFFER_LETTER', label: 'Previous Company Offer Letter', required: false },
  { type: 'CERTIFICATE', label: 'Certificate', required: false },
];

const STATUS_STYLE: Record<string, string> = {
  UNDER_REVIEW: 'bg-amber-100 text-amber-700', APPROVED: 'bg-emerald-100 text-emerald-700',
  REJECTED: 'bg-red-100 text-red-700', REUPLOAD_REQUIRED: 'bg-red-100 text-red-700',
};

function pretty(value: string) {
  return value.toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

export default function EmployeeDocumentsPage() {
  const session = useAuthSession();
  const reviewer = ['HR', 'ADMIN', 'SUPER_ADMIN'].includes(session.role);
  const manager = session.role === 'MANAGER';
  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: number; name: string }>>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(() => reviewer || manager ? null : session.employeeId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (reviewer) setDocuments(await getEmployeeDocumentReviewQueue());
      else setDocuments(await getEmployeeDocuments(manager ? selectedEmployeeId ?? undefined : undefined));
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Unable to load employee documents.'));
    } finally { setLoading(false); }
  }, [manager, reviewer, selectedEmployeeId]);

  useEffect(() => {
    if (manager || reviewer) getEmployees().then((rows) => setEmployees(rows.map((row) => ({ id: row.id, name: row.name })))).catch((loadError) => reportError(loadError, 'Unable to load employees'));
  }, [manager, reviewer]);
  useEffect(() => { void load(); }, [load]);

  const currentDocuments = useMemo(() => new Map(documents.map((document) => [document.documentType, document])), [documents]);
  const required = CHECKLIST.filter((item) => item.required);
  const approvedRequired = required.filter((item) => currentDocuments.get(item.type)?.status === 'APPROVED').length;
  const uploadAllowed = !reviewer && (!manager || selectedEmployeeId != null);

  async function upload(type: EmployeeDocumentType, file?: File) {
    if (!file) return;
    setBusy(type); setError(null);
    try {
      await uploadEmployeeDocument(file, type, manager ? selectedEmployeeId ?? undefined : undefined);
      await load();
    } catch (uploadError) { setError(getErrorMessage(uploadError, 'Document upload failed.')); }
    finally { setBusy(null); }
  }

  async function review(document: EmployeeDocument, decision: 'approve' | 'reject') {
    setBusy(String(document.id));
    try {
      if (decision === 'approve') await approveEmployeeDocument(document.id);
      else {
        const reason = prompt('Reason for rejection / re-upload:');
        if (!reason?.trim()) return;
        await rejectEmployeeDocument(document.id, reason.trim());
      }
      await load();
    } catch (reviewError) { setError(getErrorMessage(reviewError, 'Unable to review document.')); }
    finally { setBusy(null); }
  }

  return (
    <div className="space-y-5 p-1 sm:p-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div><h1 className="text-xl font-semibold text-slate-900">Employee Documents</h1><p className="mt-1 text-sm text-slate-500">Upload and verify onboarding identity, banking, and employment documents.</p></div>
          {(manager || reviewer) && <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Employee
            <select value={selectedEmployeeId ?? ''} onChange={(event) => setSelectedEmployeeId(event.target.value ? Number(event.target.value) : null)} className="mt-1 block min-w-64 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm normal-case text-slate-800">
              <option value="">{reviewer ? 'All employees' : 'Select direct report'}</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
            </select>
          </label>}
        </div>
        {!reviewer && <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3"><div className="flex items-center justify-between text-sm"><span className="font-medium text-slate-700">Required documents verified</span><span className="font-semibold text-slate-900">{approvedRequired} / {required.length}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-emerald-500" style={{ width: `${(approvedRequired / required.length) * 100}%` }} /></div></div>}
        {error && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </div>

      {reviewer ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3 text-left">Employee</th><th className="px-4 py-3 text-left">Document</th><th className="px-4 py-3 text-left">Submitted by</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-left">File</th><th className="px-4 py-3 text-left">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">
          {documents.filter((row) => !selectedEmployeeId || row.employeeId === selectedEmployeeId).map((document) => <tr key={document.id} className="hover:bg-slate-50"><td className="px-4 py-3 font-medium">{document.employee.name}<div className="text-xs font-normal text-slate-400">{document.employee.department}</div></td><td className="px-4 py-3">{CHECKLIST.find((item) => item.type === document.documentType)?.label}</td><td className="px-4 py-3 text-slate-600">{document.submittedBy.name}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${STATUS_STYLE[document.status]}`}>{pretty(document.status)}</span>{document.rejectionReason && <div className="mt-1 max-w-48 text-xs text-red-600">{document.rejectionReason}</div>}</td><td className="px-4 py-3"><FileLinks document={document} /></td><td className="px-4 py-3"><div className="flex gap-2"><button disabled={busy === String(document.id) || document.status === 'APPROVED'} onClick={() => void review(document, 'approve')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"><CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />Approve</button><button disabled={busy === String(document.id)} onClick={() => void review(document, 'reject')} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 disabled:opacity-40"><XCircle className="mr-1 inline h-3.5 w-3.5" />Reject</button></div></td></tr>)}
          {!loading && documents.length === 0 && <tr><td colSpan={6} className="py-14 text-center text-slate-400">No employee documents have been submitted.</td></tr>}
        </tbody></table></div></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{CHECKLIST.map((item) => { const document = currentDocuments.get(item.type); return <div key={item.type} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><div className="flex gap-3"><div className="rounded-xl bg-orange-50 p-2 text-orange-600"><FileImage className="h-5 w-5" /></div><div><h2 className="font-semibold text-slate-900">{item.label}</h2><p className="text-xs text-slate-500">{item.required ? 'Required' : 'Optional'} · PDF, JPG, PNG or WebP · Max 5 MB</p></div></div>{document && <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${STATUS_STYLE[document.status]}`}>{pretty(document.status)}</span>}</div>{document ? <div className="mt-4 rounded-xl bg-slate-50 p-3"><p className="truncate text-sm font-medium text-slate-700">{document.file.originalName}</p><p className="mt-1 text-xs text-slate-400">Version {document.version} · Uploaded by {document.submittedBy.name}</p>{document.rejectionReason && <p className="mt-2 text-xs text-red-600">{document.rejectionReason}</p>}<div className="mt-3"><FileLinks document={document} /></div></div> : <p className="mt-5 text-sm text-slate-400">No document uploaded.</p>}<label className={`mt-4 inline-flex cursor-pointer items-center rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white ${!uploadAllowed || busy === item.type ? 'pointer-events-none opacity-40' : ''}`}><Upload className="mr-1.5 h-3.5 w-3.5" />{document ? 'Replace document' : 'Upload document'}<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { void upload(item.type, event.target.files?.[0]); event.target.value = ''; }} /></label></div>; })}</div>
      )}
    </div>
  );
}

function FileLinks({ document }: { document: EmployeeDocument }) {
  return <div className="flex gap-3"><a href={document.previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center text-xs font-semibold text-blue-600 hover:underline"><Eye className="mr-1 h-3.5 w-3.5" />Preview</a><a href={document.downloadUrl} download className="inline-flex items-center text-xs font-semibold text-slate-700 hover:underline"><Download className="mr-1 h-3.5 w-3.5" />Download</a></div>;
}
