import type { Dispatch, SetStateAction } from 'react';
import type {
  AuditChangedFieldValue,
  ErpState,
  JournalEntry,
  JournalEntryType,
  UserProfile,
} from '../../models/types';
import type { LogicalCollectionKey } from '../../services/supabaseService';

export type AuthMode = 'loading' | 'unauthenticated' | 'supabase' | 'preview';

export type RecordAuditFn = (
  module: string,
  action: string,
  targetId?: string,
  targetLabel?: string,
  details?: string,
  meta?: {
    tableName?: string;
    recordId?: string;
    changedFields?: Record<string, AuditChangedFieldValue>;
  }
) => Promise<void>;

export type BuildResolvedJournalEntryFn = (params: {
  entryDate: string;
  journalType: JournalEntryType;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  description: string;
  rawLines: Array<{
    preferredAccountId: string;
    fallbackCode: string;
    fallbackName: string;
    debitIdr: number;
    creditIdr: number;
    memo?: string;
  }>;
  sequenceOffset?: number;
}) => JournalEntry | null;

export type BulkDeleteFlatCollectionFn = <K extends keyof ErpState>(
  stateKey: K,
  collectionKey: LogicalCollectionKey,
  ids: string[],
  auditModule: string,
  label: string
) => Promise<number>;

export interface DomainControllerDeps {
  authMode: AuthMode;
  activeCompanyId: string;
  currentUser: UserProfile | null;
  state: ErpState;
  setState: Dispatch<SetStateAction<ErpState>>;
  makeId: (prefix?: string) => string;
  recordAudit: RecordAuditFn;
  ensureSeedLocked: () => Promise<void>;
  buildResolvedJournalEntry: BuildResolvedJournalEntryFn;
  bulkDeleteFlatCollection: BulkDeleteFlatCollectionFn;
}
