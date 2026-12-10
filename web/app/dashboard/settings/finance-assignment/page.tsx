'use client';

import { useEffect, useState } from 'react';
import { assignFinance, getUnassignedFinance, type AssignmentData } from '@/api/financeAssignmentApi';

type Tab = 'customers' | 'quotes' | 'invoices';
export default function FinanceAssignmentPage() {
  const [data, setData] = useState<AssignmentData | null>(null);
  const [tab, setTab] = useState<Tab>('customers');
  const [selectedUnit, setSelectedUnit] = useState<Record<number, number>>({});
  const [selectedCustomers, setSelectedCustomers] = useState<number[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { getUnassignedFinance().then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load assignments')); }, []);
  if (!data) return <main className="p-8"><h1 className="text-2xl font-semibold">Finance assignment</h1><p className="mt-4">{error || 'Loading…'}</p></main>;
  const rows = data[tab];
  async function save() {
    try {
      const next = await assignFinance({
        customers: selectedCustomers.map((customerId) => ({ customerId, businessUnitIds: selectedUnit[customerId] ? [selectedUnit[customerId]] : [] })),
        quotes: tab === 'quotes' ? rows.filter((row) => selectedUnit[row.id]).map((row) => ({ documentId: row.id, businessUnitId: selectedUnit[row.id] })) : [],
        invoices: tab === 'invoices' ? rows.filter((row) => selectedUnit[row.id]).map((row) => ({ documentId: row.id, businessUnitId: selectedUnit[row.id] })) : [],
      });
      setData(next); setSelectedCustomers([]); setSelectedUnit({});
    } catch (e) { setError(e instanceof Error ? e.message : 'Assignment failed'); }
  }
  return <main className="max-w-5xl p-8"><h1 className="text-2xl font-semibold">Finance assignment</h1><p className="mt-2 text-sm text-gray-600">Assign existing records before sending client documents. No unit is guessed automatically.</p>{error && <p className="mt-4 text-red-600">{error}</p>}<div className="mt-6 flex gap-2">{(['customers', 'quotes', 'invoices'] as Tab[]).map((name) => <button key={name} className={`rounded px-4 py-2 ${tab === name ? 'bg-black text-white' : 'bg-gray-100'}`} onClick={() => setTab(name)}>{name} ({data.counts[name]})</button>)}</div><div className="mt-4 overflow-hidden rounded border"><table className="w-full text-left"><thead><tr className="border-b bg-gray-50"><th className="p-3">Select</th><th className="p-3">Record</th><th className="p-3">Business unit</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b"><td className="p-3"><input type="checkbox" checked={selectedCustomers.includes(row.id)} onChange={(e) => setSelectedCustomers((current) => e.target.checked ? [...current, row.id] : current.filter((id) => id !== row.id))} /></td><td className="p-3">{row.customerName || row.name || row.invoiceNo || `#${row.id}`}</td><td className="p-3"><select className="rounded border p-2" value={selectedUnit[row.id] || ''} onChange={(e) => setSelectedUnit((current) => ({ ...current, [row.id]: Number(e.target.value) }))}><option value="">Choose unit</option>{data.units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.code})</option>)}</select></td></tr>)}</tbody></table></div><button className="mt-4 rounded bg-blue-600 px-4 py-2 text-white" onClick={save}>Assign selected</button></main>;
}
