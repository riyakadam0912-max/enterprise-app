'use client';
import { useEffect, useState } from 'react';
import { getDispatchHistory, type DispatchRow } from '@/api/dispatchApi';
export function DispatchHistory({ type, id }: { type: 'INVOICE' | 'QUOTE'; id: number }) { const [rows, setRows] = useState<DispatchRow[]>([]); useEffect(() => { getDispatchHistory(type, id).then(setRows).catch(() => setRows([])); }, [id, type]); return <section aria-label="Dispatch history" className="mt-6 rounded border p-4"><h2 className="font-semibold">Dispatch history</h2><ul className="mt-3 space-y-2 text-sm">{rows.map((row) => <li key={row.id} className="flex justify-between"><span>{row.status} · {row.subject ?? 'Client document'}</span><span>{new Date(row.createdAt).toLocaleString()}</span></li>)}</ul></section>; }
