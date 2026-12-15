import { Download, Smartphone, WifiOff } from 'lucide-react';
import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useI18n } from '../lib/i18n';
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/primitives';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { tr } = useI18n();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={install}
        className="whitespace-nowrap shrink-0 border-[#1B5E99]/40 text-[#0B1B3A] hover:bg-[#EBF3FA]"
        title={tr('Install Aplikasi ERP', 'Install ERP App')}
      >
        <Download className="h-3.5 w-3.5 text-[#1B5E99]" />
        <span className={compact ? 'hidden xl:inline' : ''}>
          {tr('Install App', 'Install App')}
        </span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowIOSGuide(true)}
          className="whitespace-nowrap shrink-0 border-[#1B5E99]/40 text-[#0B1B3A] hover:bg-[#EBF3FA]"
        >
          <Smartphone className="h-3.5 w-3.5 text-[#1B5E99]" />
          <span className={compact ? 'hidden xl:inline' : ''}>
            {tr('Install iOS', 'Install iOS')}
          </span>
        </Button>

        <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide}>
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>{tr('Pasang Domestiq ERP di iPhone / iPad', 'Install Domestiq ERP on iOS')}</DialogTitle>
              <DialogDescription>
                {tr(
                  'Gunakan sebagai aplikasi layar penuh tanpa bilah browser Safari.',
                  'Run as a standalone app from your Home Screen.'
                )}
              </DialogDescription>
            </DialogHeader>
            <ol className="space-y-2 text-sm text-slate-700 list-decimal pl-5">
              <li>
                {tr(
                  'Ketuk tombol Bagikan (ikon kotak dengan panah atas) di toolbar Safari.',
                  'Tap the Share icon in the Safari toolbar.'
                )}
              </li>
              <li>
                {tr(
                  'Gulir ke bawah lalu pilih "Tambahkan ke Layar Utama" (Add to Home Screen).',
                  'Scroll down and tap "Add to Home Screen".'
                )}
              </li>
              <li>
                {tr('Ketuk "Tambah" (Add) di pojok kanan atas.', 'Tap "Add" in the top-right corner.')}
              </li>
            </ol>
            <div className="pt-4 flex justify-end">
              <Button type="button" onClick={() => setShowIOSGuide(false)}>
                {tr('Tutup', 'Close')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { tr } = useI18n();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-300 bg-[#FDF7E3] px-3 py-2 text-xs font-semibold text-[#8F670D] shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>{tr('Mode Offline — Menggunakan cache lokal.', 'Offline Mode — Using cached data.')}</span>
    </div>
  );
};
