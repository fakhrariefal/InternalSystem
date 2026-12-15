import {
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Database,
  Globe,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  ReceiptText,
  Rows3,
  Search,
  Settings,
  ShoppingCart,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { AuthMode } from '../controllers/useErpController';
import { MODULE_LABELS, useI18n } from '../lib/i18n';
import { useUiPreferences, type ThemePreference } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import {
  getMobilePrimaryTabsForRole,
  getQuickCreateActions,
  getSubTabLabel,
  NAV_GROUPS,
  type ModuleBadgeInfo,
} from '../models/navigationModel';
import { ALL_ROLES, canAccessModule } from '../models/rbac';
import type {
  AppModule,
  AppNotification,
  CompanySettings,
  UserProfile,
  UserRole,
} from '../models/types';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallControl';
import { Button, NativeSelect } from './ui/primitives';

interface AppShellProps {
  user: UserProfile;
  authMode: AuthMode;
  settings: CompanySettings;
  activeModule: AppModule;
  onSelectModule: (mod: AppModule) => void;
  badges?: Partial<Record<AppModule, ModuleBadgeInfo>>;
  notifications: AppNotification[];
  onMarkNotifRead: (id: string) => void;
  onSwitchPreviewRole: (role: UserRole) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const MODULE_ICONS: Record<AppModule, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  action_center: ListChecks,
  master: Database,
  catalog: BookOpen,
  purchasing: ShoppingCart,
  mrp: Calculator,
  inventory: Boxes,
  sales: ClipboardList,
  accounting: ReceiptText,
  reports: BarChart3,
  system: Settings,
};

export function AppShell({
  user,
  authMode,
  settings,
  activeModule,
  onSelectModule,
  badges = {},
  notifications,
  onMarkNotifRead,
  onSwitchPreviewRole,
  onLogout,
  children,
}: AppShellProps) {
  const { lang, setLang, tr } = useI18n();
  const {
    sidebarCollapsed: collapsed,
    toggleSidebarCollapsed,
    moduleTabs,
    density,
    setDensity,
    themePreference,
    setThemePreference,
    triggerQuickCreate,
    setGlobalSearchOpen,
  } = useUiPreferences();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const quickCreateRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const isPreviewMode = authMode === 'preview';

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (quickCreateOpen && quickCreateRef.current && !quickCreateRef.current.contains(target)) {
        setQuickCreateOpen(false);
      }
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setQuickCreateOpen(false);
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen, notifOpen, quickCreateOpen]);

  const accessibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.modules.filter((mod) => canAccessModule(user.role, mod)),
  })).filter((g) => g.items.length > 0);

  const accessibleCount = accessibleGroups.reduce((sum, g) => sum + g.items.length, 0);
  const accessibleMobileTabs = getMobilePrimaryTabsForRole(user.role);
  const showMobileBottomNav = accessibleCount > 1 && accessibleMobileTabs.length > 0;
  const quickCreateActions = getQuickCreateActions(user.role);

  const visibleNotifications = notifications
    .filter((n) => {
      if (n.targetRoles && n.targetRoles.length > 0) {
        return n.targetRoles.includes(user.role);
      }
      return !n.linkModule || canAccessModule(user.role, n.linkModule);
    })
    .slice()
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const unreadVisibleNotifications = visibleNotifications.filter(
    (n) => !(n.readBy || []).includes(user.uid)
  );
  const unreadCount = unreadVisibleNotifications.length;

  const activeLabels = MODULE_LABELS[activeModule];
  const activeTitle = lang === 'en' ? activeLabels.en : activeLabels.id;
  const activeSubTabLabel = getSubTabLabel(activeModule, moduleTabs[activeModule], lang);
  const isMoreModuleActive = !accessibleMobileTabs.includes(activeModule);

  const initials = (user.displayName || user.email || 'DH')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const themeOptions: Array<{
    id: ThemePreference;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'system', label: tr('Sistem', 'Auto'), Icon: Monitor },
    { id: 'light', label: tr('Terang', 'Light'), Icon: Sun },
    { id: 'dark', label: tr('Gelap', 'Dark'), Icon: Moon },
  ];

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] dark:bg-[#060E1F] text-[#0B1B3A] dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0B1B3A]/65 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Collapsible Grouped Sidebar (Desktop) & Drawer (Mobile) */}
      <aside
        aria-label={tr('Navigasi utama', 'Primary navigation')}
        className={cn(
          'fixed lg:sticky top-0 left-0 z-50 h-dvh bg-[#0B1B3A] text-slate-100 flex flex-col justify-between transition-all duration-200 shrink-0 border-r border-[#1B5E99]/25',
          collapsed ? 'w-[74px]' : 'w-72 lg:w-64',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className="flex flex-col flex-1 overflow-y-auto no-scrollbar">
          {/* Corporate Logo Header */}
          <div className="px-3 py-3 border-b border-white/10">
            <div className="flex items-center justify-between gap-2">
              {collapsed ? (
                <div className="mx-auto bg-white rounded-lg p-1.5 border border-slate-200 shadow-xs">
                  <img
                    src="/assets/aistudio/image_adf18c6a.png"
                    alt="Logo DQH"
                    className="h-7 w-auto object-contain"
                  />
                </div>
              ) : (
                <div className="flex-1 bg-white rounded-lg px-3 py-2 border-b-2 border-[#D9AA32] shadow-xs flex items-center justify-center min-w-0">
                  <img
                    src={
                      settings.logoUrl && !settings.logoUrl.startsWith('/src/assets/')
                        ? settings.logoUrl
                        : '/assets/aistudio/image_21c89ab0.png'
                    }
                    alt="Logo PT Domestiq Hub Indonesia"
                    referrerPolicy="no-referrer"
                    className="h-8 w-auto max-w-full object-contain"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={tr('Tutup menu', 'Close menu')}
                className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {!collapsed && (
              <div className="mt-2 px-1 flex items-center justify-between text-[11px] tracking-wide text-slate-300/90 font-medium">
                <span className="truncate">{settings.companyName || 'Domestiq Hub'}</span>
                <span className="text-[#D9AA32] font-semibold shrink-0">ERP</span>
              </div>
            )}
          </div>

          {/* Grouped Navigation */}
          <nav className="p-2.5 space-y-4 flex-1">
            {accessibleGroups.map((group, groupIdx) => (
              <div
                key={group.id}
                className={cn(
                  'space-y-1',
                  collapsed && groupIdx > 0 && 'pt-3 border-t border-white/10'
                )}
              >
                {!collapsed && (
                  <div className="px-2.5 pb-0.5 text-[10px] font-semibold tracking-wider text-slate-400">
                    {lang === 'en' ? group.labelEn : group.labelId}
                  </div>
                )}
                {group.items.map((modId) => {
                  const Icon = MODULE_ICONS[modId];
                  const isActive = activeModule === modId;
                  const label = lang === 'en' ? MODULE_LABELS[modId].en : MODULE_LABELS[modId].id;
                  const badge = badges[modId];
                  return (
                    <button
                      key={modId}
                      type="button"
                      onClick={() => {
                        onSelectModule(modId);
                        setMobileMenuOpen(false);
                      }}
                      title={
                        collapsed
                          ? badge
                            ? `${label} (${lang === 'en' ? badge.tooltipEn : badge.tooltipId})`
                            : label
                          : badge
                          ? lang === 'en'
                            ? badge.tooltipEn
                            : badge.tooltipId
                          : undefined
                      }
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'relative w-full flex items-center gap-2.5 px-2.5 min-h-[42px] lg:min-h-[38px] py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer',
                        collapsed && 'justify-center px-0',
                        isActive
                          ? 'bg-[#1B5E99] text-white shadow-xs'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          isActive ? 'text-[#FDF7E3]' : 'text-slate-400'
                        )}
                      />
                      {!collapsed && (
                        <>
                          <span className="truncate flex-1 text-left">{label}</span>
                          {badge && (
                            <span
                              className={cn(
                                'px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tabular-nums leading-none shrink-0',
                                badge.tone === 'danger'
                                  ? 'bg-red-500/90 text-white'
                                  : badge.tone === 'warning'
                                  ? 'bg-[#D9AA32] text-[#0B1B3A]'
                                  : isActive
                                  ? 'bg-white/20 text-white'
                                  : 'bg-white/12 text-slate-200'
                              )}
                            >
                              {badge.count > 99 ? '99+' : badge.count}
                            </span>
                          )}
                        </>
                      )}
                      {collapsed && badge && (
                        <span
                          aria-label={`${badge.count}`}
                          className={cn(
                            'absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-mono font-bold tabular-nums flex items-center justify-center',
                            badge.tone === 'danger'
                              ? 'bg-red-500 text-white'
                              : badge.tone === 'warning'
                              ? 'bg-[#D9AA32] text-[#0B1B3A]'
                              : 'bg-[#1B5E99] text-white ring-1 ring-white/30'
                          )}
                        >
                          {badge.count > 9 ? '9+' : badge.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Mobile Drawer Preferences & User Identity (Logout lives exclusively in header Profile menu) */}
          <div className="lg:hidden mt-auto p-3 border-t border-white/10 space-y-3 bg-[#091630]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-300">{tr('Bahasa', 'Language')}</span>
              <div
                role="group"
                aria-label={tr('Pilih bahasa', 'Select language')}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 p-0.5"
              >
                {(['id', 'en'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={cn(
                      'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer',
                      lang === code ? 'bg-[#D9AA32] text-[#0B1B3A]' : 'text-slate-200 hover:text-white'
                    )}
                  >
                    {code.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {isPreviewMode && (
              <div className="space-y-1">
                <label htmlFor="mobile-role-switch" className="text-[11px] text-slate-300 block">
                  {tr('Simulasi Role Preview', 'Preview Role Simulation')}
                </label>
                <NativeSelect
                  id="mobile-role-switch"
                  value={user.role}
                  onChange={(e) => onSwitchPreviewRole(e.target.value as UserRole)}
                  className="bg-[#13284F] border-white/20 text-white text-sm"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r} className="text-[#0B1B3A]">
                      {r}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}

            <div className="flex items-center gap-2.5 rounded-lg bg-white/5 p-2.5">
              <div
                aria-hidden="true"
                className="h-8 w-8 rounded-lg bg-[#13284F] text-[#D9AA32] border border-white/15 flex items-center justify-center text-xs font-bold shrink-0"
              >
                {initials || 'DH'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">{user.displayName}</div>
                <div className="text-[11px] text-[#D9AA32] truncate">{user.role}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Sidebar Collapse Toggle */}
        <div className="p-2.5 border-t border-white/10 hidden lg:block">
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label={collapsed ? tr('Perluas sidebar', 'Expand sidebar') : tr('Ciutkan sidebar', 'Collapse sidebar')}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>{tr('Ciutkan Menu', 'Collapse Menu')}</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Header */}
        <header className="sticky top-0 z-30 min-h-14 py-1.5 bg-white/95 dark:bg-[#0B1B3A]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800 px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-6">
          {/* Left Zone: Mobile Trigger + Full Unclipped Title + Desktop Sub-tab Breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={tr('Buka menu navigasi', 'Open navigation menu')}
              className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-[#0B1B3A] dark:text-slate-100 hover:bg-[#F4F7FB] dark:hover:bg-white/10 cursor-pointer shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-1.5 text-sm min-w-0 flex-1">
              <h1
                data-testid="app-header-title"
                className="text-[13px] sm:text-[15px] font-bold text-[#0B1B3A] dark:text-slate-100 leading-tight whitespace-normal break-words"
              >
                {activeTitle}
              </h1>
              {activeSubTabLabel && (
                <>
                  <ChevronRight
                    className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500 shrink-0 hidden md:inline"
                    aria-hidden="true"
                  />
                  <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate hidden md:inline">
                    {activeSubTabLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Right Zone: Search Command + Quick Create + Notifications + Unified Account Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Global Quick Search Command Bar */}
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              aria-label={tr('Pencarian cepat global (Ctrl+K)', 'Global quick search (Ctrl+K)')}
              className="inline-flex items-center justify-between gap-2 sm:gap-3 min-h-[36px] px-2 sm:px-3 md:w-52 lg:w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB]/80 dark:bg-[#10213F] hover:bg-white dark:hover:bg-[#172C52] hover:border-slate-300 dark:hover:border-slate-600 text-xs text-slate-500 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Search className="h-3.5 w-3.5 text-[#1B5E99] dark:text-[#D9AA32] shrink-0" />
                <span className="hidden md:inline truncate">
                  {tr('Cari PO, SO, SKU, Partner...', 'Search PO, SO, SKU...')}
                </span>
              </span>
              <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-[#0B1B3A] border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-300 shrink-0">
                Ctrl+K
              </kbd>
            </button>

            {/* Quick Create Menu (+ Buat) */}
            {quickCreateActions.length > 0 && (
              <div className="relative" ref={quickCreateRef}>
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  aria-expanded={quickCreateOpen}
                  aria-haspopup="menu"
                  aria-label={tr('Buat dokumen baru cepat', 'Quick create document')}
                  onClick={() => {
                    setQuickCreateOpen((prev) => !prev);
                    setNotifOpen(false);
                    setAccountMenuOpen(false);
                  }}
                  className="min-h-[36px] px-2 sm:px-3 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  <span className="hidden sm:inline">{tr('Buat', 'Create')}</span>
                  <ChevronDown className="h-3.5 w-3.5 hidden sm:inline opacity-80" />
                </Button>

                {quickCreateOpen && (
                  <div
                    role="menu"
                    aria-label={tr('Menu buat cepat', 'Quick create menu')}
                    className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1B35] shadow-xl z-50 py-1.5"
                  >
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-100 dark:border-slate-800">
                      {tr('Buat Dokumen Cepat', 'Quick Create')}
                    </div>
                    {quickCreateActions.map((act) => (
                      <button
                        key={act.kind}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setQuickCreateOpen(false);
                          onSelectModule(act.targetModule);
                          triggerQuickCreate(act.kind);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-[#F4F7FB] dark:hover:bg-white/5 transition-colors flex items-start gap-2.5 cursor-pointer"
                      >
                        <Plus className="h-4 w-4 text-[#1B5E99] dark:text-[#D9AA32] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {lang === 'en' ? act.labelEn : act.labelId}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {lang === 'en' ? act.descriptionEn : act.descriptionId}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Notification Popover Button */}
            <div className="relative" ref={notifRef}>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-expanded={notifOpen}
                aria-label={tr(
                  `Notifikasi (${unreadCount} belum dibaca)`,
                  `Notifications (${unreadCount} unread)`
                )}
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setQuickCreateOpen(false);
                  setAccountMenuOpen(false);
                }}
                className="relative h-9 w-9"
              >
                <Bell className="h-4 w-4 text-[#0B1B3A] dark:text-slate-200" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-[#D9AA32] text-[#0B1B3A] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-15 sm:top-auto sm:mt-2 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1B35] shadow-xl z-50">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {tr('Notifikasi Operasional', 'Operational Notifications')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            unreadVisibleNotifications.forEach((n) => onMarkNotifRead(n.id));
                          }}
                          className="text-[11px] font-medium text-[#1B5E99] dark:text-sky-400 hover:underline px-1.5 py-1 cursor-pointer"
                        >
                          {tr('Baca Semua', 'Read All')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white px-2 py-1 cursor-pointer"
                      >
                        {tr('Tutup', 'Close')}
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleNotifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                        {tr('Tidak ada notifikasi.', 'No notifications.')}
                      </p>
                    ) : (
                      visibleNotifications.map((n) => {
                        const isRead = (n.readBy || []).includes(user.uid);
                        return (
                          <div
                            key={n.id}
                            className={cn(
                              'p-3.5 space-y-1',
                              !isRead ? 'bg-[#EBF3FA]/50 dark:bg-sky-950/35' : 'bg-white dark:bg-[#0D1B35]'
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                                {n.title}
                              </span>
                              <span
                                className={cn(
                                  'text-[11px] font-medium shrink-0',
                                  n.severity === 'critical'
                                    ? 'text-red-700 dark:text-red-400'
                                    : n.severity === 'warning'
                                    ? 'text-[#8F670D] dark:text-[#D9AA32]'
                                    : 'text-[#1B5E99] dark:text-sky-400'
                                )}
                              >
                                {n.severity === 'critical'
                                  ? tr('Kritis', 'Critical')
                                  : n.severity === 'warning'
                                  ? tr('Peringatan', 'Warning')
                                  : 'Info'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                            <div className="flex items-center gap-3 pt-1">
                              {n.linkModule && canAccessModule(user.role, n.linkModule) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectModule(n.linkModule!);
                                    onMarkNotifRead(n.id);
                                    setNotifOpen(false);
                                  }}
                                  className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                                >
                                  {tr('Buka Modul', 'Open Module')}
                                </button>
                              )}
                              {!isRead && (
                                <button
                                  type="button"
                                  onClick={() => onMarkNotifRead(n.id)}
                                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white cursor-pointer"
                                >
                                  {tr('Tandai Dibaca', 'Mark as Read')}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Unified Account, Theme, Preview Role & Logout Menu */}
            <div className="relative pl-1.5 sm:pl-2 border-l border-slate-200 dark:border-slate-700" ref={accountMenuRef}>
              <button
                type="button"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                aria-label={tr('Menu akun & preferensi', 'Account & preferences menu')}
                data-testid="account-menu-trigger"
                onClick={() => {
                  setAccountMenuOpen((prev) => !prev);
                  setNotifOpen(false);
                  setQuickCreateOpen(false);
                }}
                className="inline-flex items-center gap-2 min-h-[36px] px-1 sm:px-2 py-1 rounded-lg hover:bg-[#F4F7FB] dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                {user.photoURL && !user.photoURL.startsWith('/src/assets/') && !avatarFailed ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-8 w-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="h-8 w-8 rounded-lg bg-[#0B1B3A] dark:bg-[#13284F] text-[#D9AA32] border border-[#1B5E99]/40 flex items-center justify-center text-xs font-bold shrink-0"
                  >
                    {initials || 'DH'}
                  </div>
                )}
                <div className="hidden md:block text-left leading-tight">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 max-w-[120px] truncate">
                    {user.displayName}
                  </div>
                  <div className="text-[11px] text-[#1B5E99] dark:text-[#D9AA32] font-medium truncate">
                    {user.role}
                  </div>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 hidden sm:inline shrink-0" />
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label={tr('Preferensi akun', 'Account preferences')}
                  className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1B35] shadow-xl z-50 overflow-hidden"
                >
                  {/* User Identity Header */}
                  <div className="px-4 py-3 bg-[#F4F7FB]/80 dark:bg-[#10213F] border-b border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100 truncate">
                      {user.displayName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {user.email}
                    </div>
                    <div className="mt-1 text-[11px] font-semibold text-[#1B5E99] dark:text-[#D9AA32]">
                      {user.role}
                      {user.department ? ` · ${user.department}` : ''}
                    </div>
                  </div>

                  {/* Workspace Preferences */}
                  <div className="p-3 space-y-3 border-b border-slate-100 dark:border-slate-800">
                    {/* Theme Toggle (System / Light / Dark) */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                        <Moon className="h-3.5 w-3.5 text-slate-400" />
                        {tr('Tema', 'Theme')}
                      </span>
                      <div
                        role="group"
                        aria-label={tr('Pilih tema warna', 'Select color theme')}
                        className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5"
                      >
                        {themeOptions.map((opt) => {
                          const ThemeIcon = opt.Icon;
                          const active = themePreference === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setThemePreference(opt.id)}
                              aria-pressed={active}
                              data-testid={`theme-option-${opt.id}`}
                              className={cn(
                                'inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer',
                                active
                                  ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                              )}
                            >
                              <ThemeIcon className="h-3 w-3" />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Bilingual Language Toggle */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                        <Globe className="h-3.5 w-3.5 text-slate-400" />
                        {tr('Bahasa', 'Language')}
                      </span>
                      <div
                        role="group"
                        aria-label={tr('Pilih bahasa aplikasi', 'Select application language')}
                        className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5"
                      >
                        {(['id', 'en'] as const).map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setLang(code)}
                            aria-pressed={lang === code}
                            className={cn(
                              'px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer',
                              lang === code
                                ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                            )}
                          >
                            {code.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Table Density Switch */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                        <Rows3 className="h-3.5 w-3.5 text-slate-400" />
                        {tr('Kerapatan Tabel', 'Table Density')}
                      </span>
                      <div
                        role="group"
                        aria-label={tr('Kerapatan tabel', 'Table density')}
                        className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5"
                      >
                        {(['comfortable', 'compact'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setDensity(mode)}
                            aria-pressed={density === mode}
                            className={cn(
                              'px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer',
                              density === mode
                                ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                            )}
                          >
                            {mode === 'comfortable'
                              ? tr('Nyaman', 'Comfort')
                              : tr('Padat', 'Compact')}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Preview Role Simulator (STRICTLY preview mode only, hidden in production) */}
                    {isPreviewMode && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <label
                          htmlFor="header-role-switch"
                          className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          <UserCheck className="h-3.5 w-3.5 text-[#1B5E99] dark:text-[#D9AA32]" />
                          {tr('Simulasi Role Preview', 'Preview Role Simulation')}
                        </label>
                        <NativeSelect
                          id="header-role-switch"
                          value={user.role}
                          onChange={(e) => onSwitchPreviewRole(e.target.value as UserRole)}
                          className="min-h-[36px] text-xs"
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    )}

                    {/* PWA Install inside Account Menu when available */}
                    <div className="empty:hidden">
                      <PWAInstallButton />
                    </div>
                  </div>

                  {/* Sign Out (exclusively inside Profile menu) */}
                  <div className="p-2">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="profile-logout-btn"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      {tr('Keluar dari Sistem', 'Sign Out')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main
          className={cn(
            'flex-1 px-3 py-4 sm:p-5 lg:p-6 lg:pb-8 max-w-[1440px] w-full mx-auto',
            showMobileBottomNav ? 'pb-20' : 'pb-6'
          )}
        >
          {children}
        </main>
      </div>

      {/* Fixed Role-Adaptive Thumb-Zone Bottom Navigation Bar (Mobile < lg) */}
      {showMobileBottomNav && (
        <nav
          aria-label={tr('Navigasi cepat mobile', 'Mobile quick navigation')}
          className="fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-white/95 dark:bg-[#0B1B3A]/95 backdrop-blur-md border-t border-slate-200/90 dark:border-slate-800 shadow-[0_-2px_10px_rgba(11,27,58,0.06)] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 items-center h-14">
            {accessibleMobileTabs.map((modId) => {
              const Icon = MODULE_ICONS[modId];
              const isActive = activeModule === modId;
              const shortLabel =
                lang === 'en' ? MODULE_LABELS[modId].shortEn : MODULE_LABELS[modId].shortId;
              const badge = badges[modId];
              return (
                <button
                  key={modId}
                  type="button"
                  onClick={() => onSelectModule(modId)}
                  className={cn(
                    'flex flex-col items-center justify-center h-full px-1 transition-colors cursor-pointer relative',
                    isActive
                      ? 'text-[#1B5E99] dark:text-[#D9AA32]'
                      : 'text-slate-500 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white'
                  )}
                >
                  {isActive && (
                    <span
                      className="absolute top-0 left-3 right-3 h-0.5 rounded-b bg-[#D9AA32]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="relative">
                    <Icon
                      className={cn(
                        'h-5 w-5',
                        isActive && 'text-[#1B5E99] dark:text-[#D9AA32]'
                      )}
                    />
                    {badge && (
                      <span
                        className={cn(
                          'absolute -top-1 -right-2 min-w-[14px] h-3.5 px-1 rounded-full text-[9px] font-mono font-bold tabular-nums flex items-center justify-center',
                          badge.tone === 'danger'
                            ? 'bg-red-600 text-white'
                            : badge.tone === 'warning'
                            ? 'bg-[#D9AA32] text-[#0B1B3A]'
                            : 'bg-[#1B5E99] text-white'
                        )}
                      >
                        {badge.count > 9 ? '9+' : badge.count}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-semibold tracking-tight mt-0.5 truncate max-w-full">
                    {shortLabel}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={cn(
                'flex flex-col items-center justify-center h-full px-1 transition-colors cursor-pointer relative',
                isMoreModuleActive
                  ? 'text-[#1B5E99] dark:text-[#D9AA32]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white'
              )}
            >
              {isMoreModuleActive && (
                <span
                  className="absolute top-0 left-3 right-3 h-0.5 rounded-b bg-[#D9AA32]"
                  aria-hidden="true"
                />
              )}
              <LayoutGrid className="h-5 w-5" />
              <span className="text-[10px] font-semibold tracking-tight mt-0.5">
                {tr('Lainnya', 'More')}
              </span>
            </button>
          </div>
        </nav>
      )}
      <OfflineIndicator />
    </div>
  );
}
