import { ArrowRight, CheckCircle2, FileText, Inbox, Mail, MessageCircle } from 'lucide-react';
import React from 'react';
import { Button } from '../../../components/ui/primitives';
import { cn } from '../../../lib/utils';
import type { CrmLead } from '../../../models/types';
import {
  CRM_STAGE_MAP,
  buildLeadMailtoUrl,
  buildLeadWhatsappUrl,
} from '../utils/crmHelpers';

interface CrmRfqInboxTabProps {
  leads: CrmLead[];
  canWrite: boolean;
  canConvertQuotation: boolean;
  onSelectLead: (lead: CrmLead) => void;
  onQualify: (leadId: string) => Promise<boolean>;
  onConvertQuotation: (leadId: string) => Promise<void>;
}

export function CrmRfqInboxTab({
  leads,
  canWrite,
  canConvertQuotation,
  onSelectLead,
  onQualify,
  onConvertQuotation,
}: CrmRfqInboxTabProps) {
  const rfqLeads = leads
    .filter((l) => l.source === 'CATALOG_RFQ')
    .sort((a, b) => {
      if (a.stage === 'NEW' && b.stage !== 'NEW') return -1;
      if (a.stage !== 'NEW' && b.stage === 'NEW') return 1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

  if (rfqLeads.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#111827] p-10 text-center space-y-2">
        <Inbox className="h-8 w-8 mx-auto text-slate-400" />
        <h3 className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
          Belum Ada RFQ Masuk dari E-Katalog
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Setiap kali buyer mengirim permintaan penawaran melalui halaman E-Katalog publik, datanya otomatis masuk ke sini beserta daftar barang dan qty.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="text-xs text-slate-500 dark:text-slate-400">
        Permintaan penawaran dari E-Katalog publik otomatis tercatat sebagai prospek CRM. Proses kualifikasi atau langsung ubah menjadi Quotation resmi dalam 1 klik.
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        {rfqLeads.map((lead) => {
          const isNew = lead.stage === 'NEW';
          const stageMeta = CRM_STAGE_MAP[lead.stage];
          const waUrl = buildLeadWhatsappUrl(lead);
          const mailUrl = buildLeadMailtoUrl(lead);
          return (
            <div
              key={lead.id}
              className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {lead.externalRefCode || lead.leadCode}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold',
                        stageMeta.badgeClass
                      )}
                    >
                      {stageMeta.labelId}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                    {lead.companyName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lead.contactName}
                    {lead.phone ? ` · ${lead.phone}` : ''}
                    {lead.email ? ` · ${lead.email}` : ''}
                  </p>
                </div>
                <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                  {lead.createdAt.slice(0, 10)}
                </span>
              </div>

              {lead.items.length > 0 && (
                <div className="rounded-lg border border-slate-100 dark:border-white/[0.06] bg-slate-50/75 dark:bg-[#0D1422] divide-y divide-slate-100 dark:divide-white/[0.05]">
                  {lead.items.slice(0, 4).map((it) => (
                    <div key={it.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-slate-700 dark:text-slate-200">
                        {it.sku ? `${it.sku} · ` : ''}
                        {it.name}
                      </span>
                      <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums shrink-0">
                        {it.qty} {it.unitLabel || 'PCS'}
                      </span>
                    </div>
                  ))}
                  {lead.items.length > 4 && (
                    <div className="px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      +{lead.items.length - 4} item lainnya
                    </div>
                  )}
                </div>
              )}

              {lead.notes && (
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                  {lead.notes}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06] mt-auto">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectLead(lead)}
                    className="text-xs font-medium text-[#1B5E99] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Lihat Detail
                  </button>
                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
                      aria-label="WhatsApp buyer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {mailUrl && (
                    <a
                      href={mailUrl}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                      aria-label="Email buyer"
                    >
                      <Mail className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {canWrite && isNew && (
                    <Button variant="outline" size="sm" onClick={() => void onQualify(lead.id)}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Kualifikasi
                    </Button>
                  )}
                  {canConvertQuotation && (
                    <Button size="sm" onClick={() => void onConvertQuotation(lead.id)}>
                      <FileText className="h-3.5 w-3.5" />
                      Quotation
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
