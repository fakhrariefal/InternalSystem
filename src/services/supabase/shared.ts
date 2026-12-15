import { supabase } from '../../lib/supabase';

export function throwIfError(error: any, context: string): void {
  if (!error) return;
  const msg = error.details ? `${error.message} (${error.details})` : error.message;
  throw new Error(`[${context}] ${msg}`);
}

export function serializePayload(table: string, payload: Record<string, unknown>, companyId?: string): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v === undefined) continue;
    const snake = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
    row[snake] = v;
  }
  if (companyId && table !== 'companies') {
    row.company_id = companyId;
  }
  return row;
}
