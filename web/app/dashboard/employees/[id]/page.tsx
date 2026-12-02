'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Eye, FileImage, Pencil } from 'lucide-react';
import { getEmployee, type Employee } from '@/api/employeesApi';
import { EmployeeDocument, getEmployeeDocuments } from '@/api/employeeDocumentsApi';
import { UserAvatar } from '@/components/common/UserAvatar';
import { getErrorMessage } from '@/lib/error-handling';

const DOCUMENT_LABELS: Record<string, string> = { AADHAAR_FRONT: 'Aadhaar Card — Front', AADHAAR_BACK: 'Aadhaar Card — Back', PAN_CARD: 'PAN Card', BANK_PASSBOOK: 'Bank Passbook', PREVIOUS_COMPANY_OFFER_LETTER: 'Previous Company Offer Letter', CERTIFICATE: 'Certificate' };
const STATUS_STYLE: Record<string, string> = { UNDER_REVIEW: 'bg-amber-100 text-amber-700', APPROVED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-red-100 text-red-700', REUPLOAD_REQUIRED: 'bg-red-100 text-red-700' };
const display = (value?: string | number | null) => value === undefined || value === null || value === '' ? '—' : String(value);
const pretty = (value: string) => value.toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');

export default function EmployeeDetailsPage() {
  const params = useParams<{ id: string }>();
  const employeeId = Number(params.id);
  const validEmployeeId = Number.isInteger(employeeId) && employeeId > 0;
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);
  const [loading, setLoading] = useState(validEmployeeId);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!validEmployeeId) return;
    let active = true;
    Promise.all([getEmployee(employeeId), getEmployeeDocuments(employeeId)])
      .then(([record, files]) => { if (active) { setEmployee(record); setDocuments(files); } })
      .catch((failure) => { if (active) setError(getErrorMessage(failure, 'Unable to load employee details.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [employeeId, validEmployeeId]);

  if (loading) return <div className="flex min-h-80 items-center justify-center"><div className="h-9 w-9 animate-spin rounded-full border-b-2 border-slate-700" /></div>;
  if (!validEmployeeId || error || !employee) return <div className="p-4 sm:p-6"><BackLink /><div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{!validEmployeeId ? 'Invalid employee.' : error ?? 'Employee not found.'}</div></div>;

  const details = [['Email', employee.email], ['Phone number', employee.phoneNumber], ['Organization', employee.organization?.name], ['Department', employee.department], ['Designation', employee.designation], ['Hire date', employee.hireDate ? new Date(employee.hireDate).toLocaleDateString() : null], ['Manager', employee.manager], ['Shift', employee.shift?.name], ['Leave balance', employee.leaveBalance], ['Account role', employee.user?.role]];
  return <div className="min-h-full bg-slate-50/60 p-4 sm:p-6">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><BackLink /><Link href={`/dashboard/employees/edit/${employee.id}`} className="inline-flex items-center rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit employee</Link></div>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center"><UserAvatar userId={employee.user?.id} name={employee.name} size="lg" className="h-16 w-16" /><div><div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold text-slate-950">{employee.name}</h1><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${(employee.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'bg-slate-100 text-slate-600' : 'bg-emerald-100 text-emerald-700'}`}>{(employee.status ?? 'ACTIVE').toLowerCase()}</span></div><p className="mt-1 text-sm text-slate-500">{display(employee.designation)} · {display(employee.department)}</p></div></div>
      <dl className="mt-6 grid gap-x-8 gap-y-5 border-t border-slate-100 pt-6 sm:grid-cols-2 xl:grid-cols-3">{details.map(([label, value]) => <div key={label}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 text-sm font-medium text-slate-800">{display(value)}</dd></div>)}</dl>
    </section>
    <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 px-5 py-4"><h2 className="font-semibold text-slate-950">Employee documents</h2><p className="mt-0.5 text-xs text-slate-500">Submitted onboarding documents and their verification status.</p></div>
      {documents.length === 0 ? <div className="py-14 text-center"><FileImage className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm text-slate-400">No documents submitted for this employee.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 text-left">Document</th><th className="px-5 py-3 text-left">File</th><th className="px-5 py-3 text-left">Submitted by</th><th className="px-5 py-3 text-left">Status</th><th className="px-5 py-3 text-left">Submitted</th><th className="px-5 py-3 text-right">File actions</th></tr></thead><tbody className="divide-y divide-slate-100">{documents.map((document) => <tr key={document.id} className="hover:bg-slate-50"><td className="px-5 py-4 font-medium text-slate-900">{DOCUMENT_LABELS[document.documentType] ?? pretty(document.documentType)}</td><td className="max-w-52 truncate px-5 py-4 text-slate-600">{document.file.originalName}</td><td className="px-5 py-4 text-slate-600">{document.submittedBy.name}</td><td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[document.status] ?? 'bg-slate-100 text-slate-600'}`}>{pretty(document.status)}</span>{document.rejectionReason && <p className="mt-1 max-w-52 text-xs text-red-600">{document.rejectionReason}</p>}</td><td className="px-5 py-4 text-slate-600">{new Date(document.submittedAt).toLocaleDateString()}</td><td className="px-5 py-4"><div className="flex justify-end gap-3"><a href={document.previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center text-xs font-semibold text-blue-600 hover:underline"><Eye className="mr-1 h-3.5 w-3.5" />Preview</a><a href={document.downloadUrl} download className="inline-flex items-center text-xs font-semibold text-slate-700 hover:underline"><Download className="mr-1 h-3.5 w-3.5" />Download</a></div></td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}

function BackLink() { return <Link href="/dashboard/employees" className="inline-flex items-center text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft className="mr-1.5 h-4 w-4" />Back to employees</Link>; }
