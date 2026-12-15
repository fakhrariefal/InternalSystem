import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://yllwvnrrlmjnoktbvdlt.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlsbHd2bnJybG1qbm9rdGJ2ZGx0Iiwicm9sZSI6ImFub24iLCJpYXQiOjVudCJ9.mock';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});
