import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { DashboardShell } from '@/components/DashboardShell';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    redirect('/login');
  }

  return (
    <DashboardShell adminEmail={admin.email} adminRole={admin.role}>
      {children}
    </DashboardShell>
  );
}
