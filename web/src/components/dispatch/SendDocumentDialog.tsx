'use client';

import { useEffect, useState } from 'react';
import { getDispatchPreview, sendDispatch, type DispatchPreview } from '@/api/dispatchApi';

export function SendDocumentDialog({ type, id, onClose }: { type: 'INVOICE' | 'QUOTE'; id: number; onClose: () => void }) {
  const [preview, setPreview] = useState<DispatchPreview | null>(null);
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  useEffect(() => { getDispatchPreview(type, id).then((value) => { setPreview(value); setTo(value.recipients[0] ?? ''); }).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load sender preview')); }, [id, type]);
  async function submit() { try { await sendDispatch({ type, id, to, message }, Boolean(preview?.needsApproval)); setSent(true); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to send document'); } }
  return <div role="dialog" aria-label="Send document" className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4"><div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Send {type.toLowerCase()}</h2><button onClick={onClose} aria-label="Close">×</button></div>{error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}{sent ? <p className="mt-6 text-emerald-700">{preview?.needsApproval ? 'Approval requested.' : 'Sent successfully.'}</p> : <><p className="mt-4 rounded bg-slate-50 p-3 text-sm">From <strong>{preview?.from ?? 'Loading…'}</strong>{preview?.needsApproval ? ' — needs approval' : ''}</p><label className="mt-4 block text-sm">Recipient<input className="mt-1 w-full rounded border p-2" value={to} onChange={(e) => setTo(e.target.value)} /></label><label className="mt-4 block text-sm">Message<textarea className="mt-1 w-full rounded border p-2" value={message} onChange={(e) => setMessage(e.target.value)} /></label><button className="mt-5 rounded bg-slate-900 px-4 py-2 text-white" onClick={submit} disabled={!preview || !to}>{preview?.needsApproval ? 'Request approval' : 'Send'}</button></>}</div></div>;
}
