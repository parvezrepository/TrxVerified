import { NextResponse, type NextRequest } from 'next/server';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError } from '@/lib/http/response';
import {
  generateSubmissionReportRows,
  serializeReportCsv,
  serializeReportXlsxBuffer,
} from '@/lib/services/dashboard-service';

export async function GET(request: NextRequest) {
  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return apiError('UNAUTHORIZED', 'Admin authentication required', 401);
  }

  const url = new URL(request.url);
  const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
  const projectId = url.searchParams.get('projectId') ?? undefined;

  try {
    const repo = getAuthoritativeRepository();
    const rows = await generateSubmissionReportRows(repo, projectId);

    if (format === 'xlsx') {
      const buffer = serializeReportXlsxBuffer(rows);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="trxverified-report.xlsx"',
        },
      });
    }

    const csv = serializeReportCsv(rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="trxverified-report.csv"',
      },
    });
  } catch (err) {
    console.error('[GET /api/admin/reports/export] Unexpected error:', err);
    return apiError('INTERNAL_ERROR', 'Failed to export report', 500);
  }
}
