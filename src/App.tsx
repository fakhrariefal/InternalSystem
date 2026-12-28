import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Toaster } from 'sonner';
import { AppShell } from './components/AppShell';
import { DocumentDetailDrawer } from './components/DocumentDetailDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { LoginView } from './components/LoginView';
import { PrintDocumentProvider } from './components/PrintableDocumentModal';
import { ModuleSkeletonLoader } from './components/ui/DataTableEnhancements';
import { useErpController } from './controllers/useErpController';
import { LanguageProvider, useI18n } from './lib/i18n';
import { UiPreferencesProvider, useUiPreferences } from './lib/uiPreferences';
import {
  buildPublicCompanyProfile,
  isPublicCatalogLocation,
} from './models/catalogModel';
import { getModuleBadges, getSubTabBadges } from './models/navigationModel';
import { canAccessModule } from './models/rbac';
import { getHrBadgeCounts } from './services/hrStore';

const DashboardView = React.lazy(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const CrmView = React.lazy(() =>
  import('./views/CrmView').then((m) => ({ default: m.CrmView }))
);
const MasterDataView = React.lazy(() =>
  import('./views/MasterDataView').then((m) => ({ default: m.MasterDataView }))
);
const CatalogView = React.lazy(() =>
  import('./views/CatalogView').then((m) => ({ default: m.CatalogView }))
);
const PublicCatalogView = React.lazy(() =>
  import('./views/PublicCatalogView').then((m) => ({ default: m.PublicCatalogView }))
);
const PurchaseOrderView = React.lazy(() =>
  import('./views/PurchaseOrderView').then((m) => ({ default: m.PurchaseOrderView }))
);
const MrpWizardView = React.lazy(() =>
  import('./views/MrpWizardView').then((m) => ({ default: m.MrpWizardView }))
);
const InventoryView = React.lazy(() =>
  import('./views/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const SalesOrderView = React.lazy(() =>
  import('./views/SalesOrderView').then((m) => ({ default: m.SalesOrderView }))
);
const AccountingView = React.lazy(() =>
  import('./views/AccountingView').then((m) => ({ default: m.AccountingView }))
);
const ReportsView = React.lazy(() =>
  import('./views/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const HrView = React.lazy(() =>
  import('./views/HrView').then((m) => ({ default: m.HrView }))
);
const SystemView = React.lazy(() =>
  import('./views/SystemView').then((m) => ({ default: m.SystemView }))
);

function AuthenticatedErpApp({
  onOpenPublicPreview,
}: {
  onOpenPublicPreview: () => void;
}) {
  const erp = useErpController();
  const { tr } = useI18n();
  const { recordModuleVisit, setModuleTab } = useUiPreferences();
  const [internalPublicPreview, setInternalPublicPreview] = useState(false);

  const effectiveModule = erp.currentUser
    ? canAccessModule(erp.currentUser.role, erp.activeModule)
      ? erp.activeModule
      : 'dashboard'
    : 'dashboard';

  useEffect(() => {
    if (erp.currentUser) {
      recordModuleVisit(effectiveModule);
    }
  }, [effectiveModule, erp.currentUser, recordModuleVisit]);

  const [hrBadgeRev, setHrBadgeRev] = useState(0);
  useEffect(() => {
    const onHrUpdate = () => setHrBadgeRev((n) => n + 1);
    window.addEventListener('dqh:hr-updated', onHrUpdate);
    return () => window.removeEventListener('dqh:hr-updated', onHrUpdate);
  }, []);

  const hrBadges = useMemo(() => {
    if (!erp.currentUser || !canAccessModule(erp.currentUser.role, 'hr')) return null;
    void hrBadgeRev;
    return getHrBadgeCounts(erp.state.settings.id || 'default', erp.state);
  }, [erp.currentUser, erp.state, hrBadgeRev]);

  const moduleBadges = useMemo(() => {
    if (!erp.currentUser) return {};
    const base = getModuleBadges(erp.state, erp.currentUser.role);
    if (hrBadges && hrBadges.total > 0) {
      base.hr = {
        count: hrBadges.total,
        tone: hrBadges.urgentContracts > 0 ? 'danger' : 'warning',
        tooltipId: `${hrBadges.pendingLeaves} cuti pending · ${hrBadges.urgentContracts} kontrak segera berakhir`,
        tooltipEn: `${hrBadges.pendingLeaves} pending leaves · ${hrBadges.urgentContracts} expiring contracts`,
      };
    }
    return base;
  }, [erp.currentUser, erp.state, hrBadges]);

  const subTabBadges = useMemo(() => {
    if (!erp.currentUser) return {};
    const user = erp.currentUser;
    const unreadNotifs = erp.state.notifications.filter((n) => {
      const visible =
        n.targetRoles && n.targetRoles.length > 0
          ? n.targetRoles.includes(user.role)
          : !n.linkModule || canAccessModule(user.role, n.linkModule);
      return visible && !(n.readBy || []).includes(user.uid);
    }).length;
    const base = getSubTabBadges(erp.state, user.role, unreadNotifs);
    if (hrBadges) {
      base.hr = {
        ...(hrBadges.pendingLeaves > 0
          ? {
              leaves: {
                count: hrBadges.pendingLeaves,
                tone: 'warning' as const,
                tooltipId: `${hrBadges.pendingLeaves} cuti menunggu persetujuan`,
                tooltipEn: `${hrBadges.pendingLeaves} pending leave requests`,
              },
            }
          : {}),
        ...(hrBadges.urgentContracts > 0
          ? {
              contracts: {
                count: hrBadges.urgentContracts,
                tone: 'danger' as const,
                tooltipId: `${hrBadges.urgentContracts} kontrak segera berakhir`,
                tooltipEn: `${hrBadges.urgentContracts} expiring contracts`,
              },
            }
          : {}),
      };
    }
    return base;
  }, [erp.currentUser, erp.state, hrBadges]);

  if (erp.authMode === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1B3A] text-white px-4">
        <div className="text-center space-y-4">
          <div className="mx-auto w-fit rounded-lg bg-white px-4 py-2.5 shadow-md border-b-2 border-[#D9AA32]">
            <img
              src="/assets/aistudio/image_21c89ab0.png"
              alt="PT Domestiq Hub Indonesia"
              className="h-9 w-auto object-contain"
            />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-semibold tracking-tight text-white">
              Domestiq Hub System
            </div>
            <div className="text-xs text-slate-300">
              {tr(
                'Memuat sesi otentikasi & konfigurasi korporat...',
                'Loading authentication session & corporate workspace...'
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (erp.authMode === 'unauthenticated' || !erp.currentUser) {
    return (
      <LoginView
        onEmailLogin={erp.loginWithEmail}
        onGoogleLogin={erp.loginWithGoogle}
        onResetPassword={erp.sendPasswordReset}
        busy={erp.authBusy}
        error={erp.authError}
        infoMessage={erp.authInfo}
      />
    );
  }

  if (internalPublicPreview) {
    return (
      <Suspense fallback={<ModuleSkeletonLoader />}>
        <PublicCatalogView
          isInternalPreview
          initialSnapshot={{
            company: buildPublicCompanyProfile(erp.state.settings),
            categories: erp.state.catalogCategories,
            items: erp.state.catalogItems,
            brands: erp.state.settings.catalogBrands || [],
            updatedAt: new Date().toISOString(),
          }}
          onExitPreview={() => setInternalPublicPreview(false)}
          onRfqCaptured={(record) => {
            erp.capturePreviewRfqLead({
              refCode: record.refCode,
              companyName: record.companyName,
              contactName: record.name,
              phone: record.whatsapp,
              email: record.email,
              notes: record.notes,
              items: [
                ...record.items.map((it) => ({
                  id: it.id,
                  sku: it.sku,
                  name: it.name,
                  brand: it.brand,
                  unitLabel: it.unitLabel,
                  qty: it.qty,
                  variantLabel: it.variantLabel,
                })),
                ...record.customItems.map((c) => ({
                  id: c.id,
                  name: c.name,
                  unitLabel: c.unitLabel,
                  qty: c.qty,
                  isCustom: true,
                })),
              ],
            });
          }}
        />
      </Suspense>
    );
  }

  return (
    <>
      <AppShell
        user={erp.currentUser}
        authMode={erp.authMode}
        settings={erp.state.settings}
        activeModule={effectiveModule}
        onSelectModule={erp.setActiveModule}
        onSelectSubTab={(mod, tabKey) => {
          setModuleTab(mod, tabKey);
          erp.setActiveModule(mod);
        }}
        badges={moduleBadges}
        subTabBadges={subTabBadges}
        notifications={erp.state.notifications}
        onMarkNotifRead={erp.markNotificationRead}
        onSwitchPreviewRole={erp.switchPreviewRole}
        onLogout={erp.logout}
      >
        <Suspense fallback={<ModuleSkeletonLoader />}>
          {effectiveModule === 'dashboard' && <DashboardView erp={erp} />}
          {effectiveModule === 'crm' && <CrmView erp={erp} />}
          {effectiveModule === 'master' && <MasterDataView erp={erp} />}
          {effectiveModule === 'catalog' && (
            <CatalogView
              erp={erp}
              onOpenPublicPreview={() => {
                onOpenPublicPreview();
                setInternalPublicPreview(true);
              }}
              onOpenMasterData={() => erp.setActiveModule('master')}
            />
          )}
          {effectiveModule === 'purchasing' && <PurchaseOrderView erp={erp} />}
          {effectiveModule === 'mrp' && <MrpWizardView erp={erp} />}
          {effectiveModule === 'inventory' && <InventoryView erp={erp} />}
          {effectiveModule === 'sales' && <SalesOrderView erp={erp} />}
          {effectiveModule === 'accounting' && <AccountingView erp={erp} />}
          {effectiveModule === 'reports' && <ReportsView erp={erp} />}
          {effectiveModule === 'hr' && <HrView erp={erp} />}
          {effectiveModule === 'system' && <SystemView erp={erp} />}
        </Suspense>
      </AppShell>

      <GlobalSearchModal
        state={erp.state}
        userRole={erp.currentUser.role}
        onNavigateModule={erp.setActiveModule}
      />
      <DocumentDetailDrawer
        state={erp.state}
        userRole={erp.currentUser.role}
        onNavigateModule={erp.setActiveModule}
      />
    </>
  );
}

function DomestiqHubApp() {
  const [isPublicRoute, setIsPublicRoute] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isPublicCatalogLocation(window.location.search, window.location.hash)
      : false
  );

  useEffect(() => {
    const onLocationChange = () => {
      setIsPublicRoute(
        isPublicCatalogLocation(window.location.search, window.location.hash)
      );
    };
    window.addEventListener('popstate', onLocationChange);
    window.addEventListener('hashchange', onLocationChange);
    return () => {
      window.removeEventListener('popstate', onLocationChange);
      window.removeEventListener('hashchange', onLocationChange);
    };
  }, []);

  if (isPublicRoute) {
    return (
      <Suspense fallback={<ModuleSkeletonLoader />}>
        <PublicCatalogView />
      </Suspense>
    );
  }

  return <AuthenticatedErpApp onOpenPublicPreview={() => undefined} />;
}

function ThemedToaster() {
  const { theme } = useUiPreferences();
  return <Toaster position="top-right" richColors theme={theme} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <UiPreferencesProvider>
          <PrintDocumentProvider>
            <DomestiqHubApp />
            <ThemedToaster />
          </PrintDocumentProvider>
        </UiPreferencesProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
