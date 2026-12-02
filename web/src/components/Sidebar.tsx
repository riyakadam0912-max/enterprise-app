'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Menu } from 'lucide-react';
import { useAuthSession } from '@/stores/auth-store';
import { useAuth } from '@/providers/AuthProvider';
import { UserAvatar } from '@/components/common/UserAvatar';
import {
  canAccessModule,
  getModuleByLabel,
  hasModulePermissionCatalog,
} from '@/config/module-access';

// ── SVG icon components ──────────────────────────────────────────────────────
const stroke = { fill: 'none' as const, stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

function GridIcon()       { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>; }
function UsersIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>; }
function BriefcaseIcon()  { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v2"/></svg>; }
function CheckIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>; }
function ClockIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>; }
function CalendarCheckIcon(){ return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg>; }
function FileTextIcon()   { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>; }
function BookIcon()       { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z"/></svg>; }
function FormIcon()       { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>; }
function InboxIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><polyline points="22 13 16 13 14 16 10 16 8 13 2 13"/><path d="M5.45 5.11L2 13v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.45-7.89A2 2 0 0016.76 4H7.24a2 2 0 00-1.79 1.11z"/></svg>; }
function MegaphoneIcon()  { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>; }
function RupeeIcon()      { return <span className="inline-flex w-4.25 h-4.25 shrink-0 items-center justify-center text-[15px] font-semibold leading-none">₹</span>; }
function WalletIcon()     { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M21 8H3a2 2 0 00-2 2v8a2 2 0 002 2h18a2 2 0 002-2v-8a2 2 0 00-2-2z"/><path d="M16 8V6a2 2 0 00-2-2H5"/><circle cx="17" cy="14" r="1"/></svg>; }
function CoinsIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>; }
function FolderIcon()     { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>; }
function ContactsIcon()   { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 11l-4 4-1.5-1.5"/></svg>; }
function EventsIcon()     { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>; }
function TrendingUpIcon() { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>; }
function TagIcon()        { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>; }
function LeadsIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" {...stroke}><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.58-7 8-7s8 3 8 7"/><path d="M18 14l2 2 4-4"/></svg>; }
function CreditCardIcon()   { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>; }
function BarChartIcon()     { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>; }
function ShieldAlertIcon()  { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>; }
function OrganizationIcon() { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2"/></svg>; }
function MailIcon()         { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/></svg>; }

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`w-3.5 h-3.5 shrink-0 ${className ?? ''}`} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function ChevronUpDownIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

// ── Child item icons ──────────────────────────────────────────────────────────
function PlusCircleIcon()  { return <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>; }
function ReportIcon()      { return <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>; }
function KanbanIcon()      { return <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="11" rx="1"/><rect x="17" y="3" width="5" height="14" rx="1"/></svg>; }
function QuoteIcon()      { return <svg viewBox="0 0 24 24" className="w-4.25 h-4.25 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>; }

// ── Navigation config ─────────────────────────────────────────────────────────
type ChildItem = { label: string; href: string; icon?: React.ReactNode };
type NavLink     = { type: 'link';     label: string; href: string; icon: React.ReactNode };
type NavDropdown = { type: 'dropdown'; id: string;   label: string; icon: React.ReactNode; children: ChildItem[] };
type NavItem = NavLink | NavDropdown;

const navConfig: NavItem[] = [
  { type: 'link', label: 'Dashboard', href: '/dashboard', icon: <GridIcon /> },
  { type: 'link', label: 'My Business Units', href: '/dashboard/business-units', icon: <OrganizationIcon /> },
  {
    type: 'dropdown', id: 'timesheets', label: 'Timesheets', icon: <ClockIcon />,
    children: [
      { label: 'Timesheets Report', href: '/dashboard/timesheets',          icon: <ReportIcon /> },
      { label: 'Statuses',          href: '/dashboard/timesheets/statuses', icon: <KanbanIcon /> },
    ],
  },
  { type: 'link', label: 'Attendance', href: '/dashboard/attendance', icon: <CalendarCheckIcon /> },
  { type: 'link', label: 'Calendar', href: '/dashboard/calendar', icon: <EventsIcon /> },
  { type: 'link', label: 'Projects', href: '/dashboard/projects', icon: <FolderIcon /> },
  { type: 'link', label: 'Tasks', href: '/dashboard/tasks', icon: <CheckIcon /> },
  {
    type: 'dropdown', id: 'requests', label: 'Requests', icon: <InboxIcon />,
    children: [
      { label: '+ Leave Requests', href: '/dashboard/requests/add',         icon: <PlusCircleIcon /> },
      { label: 'All Requests',     href: '/dashboard/requests',             icon: <ReportIcon /> },
      { label: 'Employee Documents', href: '/dashboard/requests/documents', icon: <FileTextIcon /> },
      { label: 'Leave Types',      href: '/dashboard/requests/leave-types', icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'campaign-leads', label: 'Campaign Leads', icon: <TrendingUpIcon />,
    children: [
      { label: '+ Campaign Leads',    href: '/dashboard/campaign-leads/add',          icon: <PlusCircleIcon /> },
      { label: 'Campaign Leads R...', href: '/dashboard/campaign-leads',              icon: <ReportIcon /> },
      { label: 'Source Types',        href: '/dashboard/campaign-leads/source-types', icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'leads', label: 'Leads', icon: <LeadsIcon />,
    children: [
      { label: '+ Leads',      href: '/dashboard/leads/add',      icon: <PlusCircleIcon /> },
      { label: 'Leads Report', href: '/dashboard/leads',          icon: <ReportIcon /> },
      { label: 'Statuses',     href: '/dashboard/leads/statuses', icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'deals', label: 'Deals', icon: <BriefcaseIcon />,
    children: [
      { label: '+ Deals',   href: '/dashboard/deals/add',    icon: <PlusCircleIcon /> },
      { label: 'All Deals', href: '/dashboard/deals',        icon: <ReportIcon /> },
      { label: 'Pipeline',  href: '/dashboard/deals/pipeline', icon: <KanbanIcon /> },
      { label: 'Stages',    href: '/dashboard/deals/stages', icon: <KanbanIcon /> },
    ],
  },
  { type: 'link', label: 'Quotes', href: '/dashboard/quotes', icon: <QuoteIcon /> },
  { type: 'link', label: 'Items', href: '/dashboard/items', icon: <TagIcon /> },
  { type: 'link', label: 'Invoices', href: '/dashboard/invoices', icon: <FileTextIcon /> },
  {
    type: 'dropdown', id: 'accounts', label: 'Accounts', icon: <CoinsIcon />,
    children: [
      { label: 'Accounts Overview', href: '/dashboard/accounts', icon: <ReportIcon /> },
      { label: 'Expenses', href: '/dashboard/expenses', icon: <RupeeIcon /> },
    ],
  },
  {
    type: 'link', label: 'Payments', href: '/dashboard/payments', icon: <CreditCardIcon />,
  },
  {
    type: 'link', label: 'Payroll', href: '/dashboard/payroll', icon: <WalletIcon />,
  },
  {
    type: 'link', label: 'Reports', href: '/dashboard/reports', icon: <BarChartIcon />,
  },
  {
    type: 'link', label: 'Audit Logs', href: '/dashboard/audit-logs', icon: <ShieldAlertIcon />,
  },
  {
    type: 'dropdown', id: 'ledger', label: 'Ledger', icon: <BookIcon />,
    children: [
      { label: '+ Ledger Entries',  href: '/dashboard/ledger-entries/add', icon: <PlusCircleIcon /> },
      { label: 'All Ledger Entries', href: '/dashboard/ledger-entries',    icon: <ReportIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'tickets', label: 'Tickets', icon: <TagIcon />,
    children: [
      { label: '+ Tickets',    href: '/dashboard/tickets/add',          icon: <PlusCircleIcon /> },
      { label: 'All Tickets',  href: '/dashboard/tickets',              icon: <ReportIcon /> },
      { label: 'Ticket Types', href: '/dashboard/tickets/ticket-types', icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'forms', label: 'Forms', icon: <FormIcon />,
    children: [
      { label: 'Dynamic Forms', href: '/dashboard/forms/dynamic', icon: <ReportIcon /> },
      { label: 'Form Status',   href: '/dashboard/forms/status',  icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'expenses', label: 'Expenses', icon: <RupeeIcon />,
    children: [
      { label: '+ Expenses',    href: '/dashboard/expenses/add',            icon: <PlusCircleIcon /> },
      { label: 'All Expenses',  href: '/dashboard/expenses',                icon: <ReportIcon /> },
      { label: 'Categories',    href: '/dashboard/expenses/categories',     icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'contacts', label: 'Contacts', icon: <ContactsIcon />,
    children: [
      { label: '+ Contacts',        href: '/dashboard/contacts/add',        icon: <PlusCircleIcon /> },
      { label: 'All Contacts',      href: '/dashboard/contacts',            icon: <ReportIcon /> },
      { label: 'Contact Statuses',  href: '/dashboard/contacts/statuses',   icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'customers', label: 'Customers', icon: <ContactsIcon />,
    children: [
      { label: '+ Customers', href: '/dashboard/customers/add', icon: <PlusCircleIcon /> },
      { label: 'All Customers', href: '/dashboard/customers', icon: <ReportIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'clients', label: 'Clients', icon: <ContactsIcon />,
    children: [
      { label: '+ Client User', href: '/dashboard/clients/add', icon: <PlusCircleIcon /> },
      { label: 'All Client Users', href: '/dashboard/clients', icon: <ReportIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'events', label: 'Events', icon: <EventsIcon />,
    children: [
      { label: '+ Events',     href: '/dashboard/events/add',        icon: <PlusCircleIcon /> },
      { label: 'All Events',   href: '/dashboard/events',            icon: <ReportIcon /> },
      { label: 'Event Types',  href: '/dashboard/events/event-types', icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'dropdown', id: 'campaigns', label: 'Marketing Campaigns', icon: <MegaphoneIcon />,
    children: [
      { label: '+ Marketing Campai...', href: '/dashboard/marketing-campaigns/add',      icon: <PlusCircleIcon /> },
      { label: 'All Marketing Cam...',  href: '/dashboard/marketing-campaigns',           icon: <ReportIcon /> },
      { label: 'Channels',              href: '/dashboard/marketing-campaigns/channels',  icon: <KanbanIcon /> },
    ],
  },
  {
    type: 'link', label: 'Employee Management', href: '/dashboard/employees', icon: <UsersIcon />,
  },
  {
    type: 'link', label: 'Organization', href: '/dashboard/organization', icon: <OrganizationIcon />,
  },
  {
    type: 'link', label: 'Email Preview', href: '/dashboard/email-preview', icon: <MailIcon />,
  },
];

interface SidebarProps {
  currentPath: string;
}

const EMPLOYEE_VISIBLE_LABELS = new Set([
  'Dashboard',
  'Contacts',
  'Timesheets',
  'Attendance',
  'Calendar',
  'Events',
  'Requests',
  'Expenses',
  'Forms',
  'Projects',
  'Tasks',
]);

const MANAGER_VISIBLE_LABELS = new Set([
  'Dashboard',
  'Expenses',
  'Attendance',
  'Calendar',
  'Requests',
  'Reports',
  'Timesheets',
  'Employee Management',
  'Events',
  'Forms',
  'Projects',
  'Tasks',
]);

function filterEventManagementChildren(item: NavItem): NavItem {
  if (item.type === 'dropdown' && item.id === 'events') {
    return {
      ...item,
      children: item.children.filter((child) => child.label !== '+ Events'),
    };
  }
  return item;
}

function flattenNavigation(items: NavItem[]): NavItem[] {
  return items.map((item) => {
    if (item.type === 'link') return item;
    const primaryChild = item.children.find(
      (child) => !child.href.endsWith('/add') && !/status|type|pipeline|stage|category/i.test(child.label),
    ) ?? item.children[0];
    return {
      type: 'link',
      label: item.label,
      href: primaryChild?.href ?? '/dashboard',
      icon: item.icon,
    };
  });
}

const HR_VISIBLE_LABELS = new Set([
  'Dashboard',
  'Timesheets',
  'Attendance',
  'Invoices',
  'Accounts',
  'Payments',
  'Payroll',
  'Reports',
  'Audit Logs',
  'Ledger',
  'Requests',
  'Tickets',
  'Forms',
  'Expenses',
  'Contacts',
  'Events',
  'Marketing Campaigns',
  'Employee Management',
]);

function getMatchedDropdownId(items: NavItem[], path: string): string | null {
  const match = items.find(
    (item): item is NavDropdown =>
      item.type === 'dropdown' &&
      item.children.some((c) => path === c.href || path.startsWith(c.href + '/')),
  );
  return match ? match.id : null;
}

export default function Sidebar({ currentPath }: SidebarProps) {
  const router = useRouter();
  const { logout } = useAuth();
  const session = useAuthSession();
  const role = session.role;
  const currentUser = session.user;
  const [isCollapsed, setIsCollapsed] = useState(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.localStorage.getItem('sidebar-collapsed') === 'true';
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const [openMenu, setOpenMenu] = useState<string | null>(() => {
    const initialItems = role === 'EMPLOYEE'
      ? navConfig.filter((item) => EMPLOYEE_VISIBLE_LABELS.has(item.label))
      : role === 'MANAGER'
        ? navConfig.filter((item) => MANAGER_VISIBLE_LABELS.has(item.label))
        : navConfig;
    return getMatchedDropdownId(initialItems, currentPath);
  });
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  useEffect(() => {
    window.localStorage.setItem('sidebar-collapsed', String(isCollapsed));
  }, [isCollapsed]);

  const visibleNavConfig = useMemo(
    () => {
      const withBusinessUnitAdminLink = (items: NavItem[]) =>
        session.isBusinessUnitAdmin
          ? [...items, navConfig.find((item) => item.type === 'link' && item.label === 'My Business Units')!]
          : items;
      if (hasModulePermissionCatalog(session.permissions)) {
        const permittedItems = navConfig.filter((item) => {
          if (item.label === 'Dashboard' || item.label === 'My Business Units') return true;
          const navigationModule = getModuleByLabel(item.label);
          return !navigationModule || canAccessModule(navigationModule.id, role, session.permissions);
        });
        const scopedItems = role === 'EMPLOYEE' || role === 'MANAGER'
          ? permittedItems.map(filterEventManagementChildren)
          : permittedItems;
        return flattenNavigation(withBusinessUnitAdminLink(
          scopedItems.filter((item) => item.label !== 'My Business Units'),
        ));
      }
      if (role === 'EMPLOYEE') {
        return flattenNavigation(withBusinessUnitAdminLink(navConfig
          .filter((item) => EMPLOYEE_VISIBLE_LABELS.has(item.label))
          .map(filterEventManagementChildren)));
      }
      if (role === 'MANAGER') {
        return flattenNavigation(withBusinessUnitAdminLink(navConfig
          .filter((item) => MANAGER_VISIBLE_LABELS.has(item.label))
          .map(filterEventManagementChildren)));
      }
      if (role === 'HR') {
        return flattenNavigation(navConfig.filter((item) => HR_VISIBLE_LABELS.has(item.label)));
      }
      if (role === 'SUPER_ADMIN') {
        return flattenNavigation(navConfig.filter((item) => item.label !== 'My Business Units'));
      }
      return role === 'ADMIN'
        ? flattenNavigation(navConfig)
        : flattenNavigation(navConfig.filter((item) => item.label !== 'Organization' && item.label !== 'Items'));
    },
    [role, session.isBusinessUnitAdmin, session.permissions],
  );

  // Only one dropdown open at a time
  const toggleMenu = (id: string) => {
    setOpenMenu((prev) => (prev === id ? null : id));
  };

  // Close user dropdown when clicking outside
  useEffect(() => {
    function onOutsideClick(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  useEffect(() => {
    queueMicrotask(() => setMobileOpen(false));
  }, [currentPath]);

  const sidebarWidthClass = isCollapsed ? 'w-20' : 'w-72';

  return (
    <>
      <button
        type="button"
        aria-label="Open navigation"
        className="fixed left-4 top-4 z-50 rounded-full border border-slate-200 bg-white/90 p-2 shadow-sm backdrop-blur lg:hidden"
        onClick={() => setMobileOpen(true)}
      >
        <Menu className="h-5 w-5 text-slate-700" />
      </button>

      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside
        key={role}
        className={`sidebar-shell ${sidebarWidthClass} fixed inset-y-0 left-0 z-50 flex h-screen flex-col overflow-hidden border-r border-slate-800/70 shadow-2xl transition-all duration-300 ease-out lg:static lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
        onTouchStart={(event) => {
          touchStartX.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          if (touchStartX.current == null) {
            return;
          }
          const delta = (event.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
          if (delta > 60) {
            setMobileOpen(true);
          } else if (delta < -60) {
            setMobileOpen(false);
          }
          touchStartX.current = null;
        }}
      >
        <div className={`sidebar-brand flex items-center justify-between py-4 ${isCollapsed ? 'px-1.5' : 'px-4 lg:px-5'}`}>
          <div className="flex min-w-0 items-center gap-3">
            {session.organizationLogo ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={session.organizationLogo}
                  alt={session.organizationName ?? 'Organization logo'}
                  className="sidebar-brand-mark h-9 w-9 shrink-0 rounded-xl object-cover"
                  onError={(event) => {
                    (event.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              </>
            ) : (
              <div className="sidebar-brand-mark flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500">
                <span className="text-base font-bold text-white">
                  {session.organizationName?.trim().charAt(0).toUpperCase() ?? 'E'}
                </span>
              </div>
            )}
            <div className={`min-w-0 transition-all duration-300 ${isCollapsed ? 'hidden' : 'block'}`}>
              <p className="sidebar-brand-title truncate">{session.organizationName ?? 'Enterprise'}</p>
              <p className="sidebar-brand-subtitle">Management System</p>
            </div>
          </div>
          <button
            type="button"
            aria-label={isCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            className="hidden rounded-full border border-slate-700/70 p-1.5 text-slate-300 transition hover:bg-slate-800 lg:inline-flex"
            onClick={() => setIsCollapsed((value) => !value)}
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* ── Navigation ── */}
        <nav className="sidebar-nav flex-1 overflow-y-auto py-3 px-2.5 scrollbar-hide">
  {visibleNavConfig.map((item) => {

    // ── Flat link ──
    if (item.type === 'link') {
      const isActive = item.href === '/dashboard'
        ? currentPath === '/dashboard'
        : currentPath === item.href || currentPath.startsWith(item.href + '/');

      return (
        <Link
          key={item.href}
          href={item.href}
          className={`sidebar-item mb-0.5 ${
            isActive
              ? 'sidebar-item--active'
              : ''
          }`}
          title={isCollapsed ? item.label : undefined}
          onClick={closeMobile}
        >
          {item.icon}
          <span className={`truncate transition-all duration-300 ${isCollapsed ? 'hidden' : 'inline'}`}>{item.label}</span>
        </Link>
      );
    }

    // ── Dropdown ──
    const isOpen           = openMenu === item.id;
    const isAnyChildActive = item.children.some(
      (c) => currentPath === c.href || currentPath.startsWith(c.href + '/')
    );

    return (
      <div key={item.id} className="mb-0.5">

        {/* Parent row */}
        <button
          onClick={() => toggleMenu(item.id)}
          className={`sidebar-item ${
            isAnyChildActive && !isOpen
              ? 'sidebar-item--current'
              : isOpen
                ? 'sidebar-item--open'
                : ''
          }`}
          title={isCollapsed ? item.label : undefined}
        >
          {item.icon}
          <span className={`flex-1 text-left transition-all duration-300 ${isCollapsed ? 'hidden' : 'inline'}`}>{item.label}</span>
          <ChevronRightIcon
            className={`sidebar-chevron transition-transform duration-200 ${
              isOpen ? 'rotate-90' : ''
            } ${
              isAnyChildActive && !isOpen ? 'sidebar-chevron--active' : ''
            } ${isCollapsed ? 'hidden' : ''}`}
          />
        </button>

        {/* Children */}
        <div
          className={`overflow-hidden transition-all duration-300 ease-in-out ${
            isOpen ? 'max-h-125 opacity-100' : 'max-h-0 opacity-0'
          }`}
        >
          <div className="sidebar-subnav space-y-0.5">
            {item.children.map((child) => {
              const isChildActive =
                currentPath === child.href ||
                currentPath.startsWith(child.href + '/');

              return (
                <Link
                  key={child.href}
                  href={child.href}
                  className={`sidebar-subitem ${
                    isChildActive
                      ? 'sidebar-subitem--active'
                      : ''
                  }`}
                  title={isCollapsed ? child.label : undefined}
                  onClick={closeMobile}
                >
                  {child.icon ? (
                    <span className="sidebar-subitem-icon">
                      {child.icon}
                    </span>
                  ) : (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                        isChildActive ? 'bg-orange-400' : 'bg-slate-500'
                      }`}
                    />
                  )}
                  <span className={`truncate transition-all duration-300 ${isCollapsed ? 'hidden' : 'inline'}`}>{child.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

      </div>
    );
  })}
</nav>

      {/* ── User profile (dropdown opens upward) ── */}
      <div className="sidebar-user-panel" ref={userMenuRef}>

        {/* Popup menu */}
        <div
          className={`sidebar-user-popover absolute bottom-full left-3 right-3 mb-2 rounded-xl overflow-hidden z-50 transition-all duration-200 ease-in-out origin-bottom ${
            userMenuOpen ? 'opacity-100 scale-y-100 pointer-events-auto' : 'opacity-0 scale-y-95 pointer-events-none'
          }`}
        >
          <Link
            href="/dashboard/profile"
            className="sidebar-user-link"
            onClick={closeMobile}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" {...stroke}><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            Profile
          </Link>
          <button
            onClick={handleLogout}
            className="sidebar-user-link sidebar-user-link--danger w-full border-t border-slate-700/60"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" {...stroke}><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            Logout
          </button>
        </div>

        {/* Profile trigger */}
        <button
          onClick={() => setUserMenuOpen((v) => !v)}
          className={`sidebar-user-trigger w-full px-3 py-2 ${
            userMenuOpen ? 'sidebar-user-trigger--open' : ''
          }`}
          title={isCollapsed ? currentUser?.name ?? 'User' : undefined}
        >
          <div className="sidebar-user-avatar relative shrink-0">
            <UserAvatar
              userId={currentUser?.id}
              fileId={session.avatarFileId}
              name={currentUser?.name}
            />
            <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#111827]" />
          </div>
          <div className={`flex-1 text-left min-w-0 leading-tight transition-all duration-300 ${isCollapsed ? 'hidden' : 'block'}`}>
            <p className="sidebar-user-name truncate">{currentUser?.name ?? 'User'}</p>
            <p className="sidebar-user-role truncate">
              {currentUser?.jobTitle ?? currentUser?.designation ?? currentUser?.position ?? currentUser?.role ?? role}
            </p>
            {(currentUser?.department || currentUser?.team) && (
              <p className="sidebar-user-meta truncate">
                {currentUser?.department ?? currentUser?.team}
              </p>
            )}
          </div>
          <ChevronUpDownIcon open={userMenuOpen} />
        </button>

      </div>

    </aside>
    </>
  );
}
