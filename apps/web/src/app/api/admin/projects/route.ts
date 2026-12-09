import { AdminRole, parseAmountToMinorUnits, ProjectCreateSchema } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { parseDeleteTargetId } from '@/lib/http/parse-id';
import { apiError, apiSuccess } from '@/lib/http/response';

const ProjectPatchSchema = z.object({
  id: z.string().uuid(),
  projectName: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  fixedAmount: z.union([z.string(), z.number().nonnegative()]).nullable().optional(),
  paymentInstructions: z.string().trim().max(500).nullable().optional(),
  strictReceiverMatch: z.boolean().optional(),
  googleSheetId: z.string().trim().max(255).nullable().optional(),
  googleSheetTab: z.string().trim().max(128).nullable().optional(),
  isActive: z.boolean().optional(),
});

function resolveFixedAmountMinor(
  raw: string | number | null | undefined
): { valid: true; value: number | null | undefined } | { valid: false } {
  if (raw === undefined) return { valid: true, value: undefined };
  if (raw === null) return { valid: true, value: null };
  if (typeof raw === 'string' && raw.trim() === '') return { valid: true, value: null };

  const minor = parseAmountToMinorUnits(raw);
  if (minor === null || minor <= 0) {
    return { valid: false };
  }
  return { valid: true, value: minor };
}

export async function GET() {
  const admin = await getAuthenticatedAdmin();
  if (!admin) return apiError('UNAUTHORIZED', 'Admin authentication required', 401);

  try {
    const repo = getAuthoritativeRepository();
    const projects = await repo.listProjects();
    return apiSuccess({ items: projects }, 200);
  } catch (err) {
    console.error('[GET /api/admin/projects]', err);
    return apiError('INTERNAL_ERROR', 'Failed to list projects', 500);
  }
}

export async function POST(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = ProjectCreateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid project payload', 400, parsed.error.flatten());
  }

  const fixedAmountRes = resolveFixedAmountMinor(parsed.data.fixedAmount);
  if (!fixedAmountRes.valid) {
    return apiError(
      'INVALID_AMOUNT',
      'Fixed amount must be greater than 0 BDT, or leave blank for flexible amount',
      400
    );
  }

  try {
    const repo = getAuthoritativeRepository();
    const project = await repo.createProject({
      project_name: parsed.data.projectName,
      project_code: parsed.data.projectCode.toUpperCase(),
      description: parsed.data.description ?? null,
      fixed_amount: fixedAmountRes.value ?? null,
      payment_instructions: parsed.data.paymentInstructions?.trim() || null,
      strict_receiver_match: parsed.data.strictReceiverMatch,
      google_sheet_id: parsed.data.googleSheetId?.trim() || null,
      google_sheet_tab: parsed.data.googleSheetTab?.trim() || null,
      is_active: parsed.data.isActive,
    });
    return apiSuccess({ project }, 201);
  } catch (err) {
    console.error('[POST /api/admin/projects]', err);
    return apiError('INTERNAL_ERROR', 'Failed to create project', 500);
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('INVALID_JSON', 'Malformed JSON body', 400);
  }

  const parsed = ProjectPatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid project update payload', 400, parsed.error.flatten());
  }

  const fixedAmountRes = resolveFixedAmountMinor(parsed.data.fixedAmount);
  if (!fixedAmountRes.valid) {
    return apiError(
      'INVALID_AMOUNT',
      'Fixed amount must be greater than 0 BDT, or leave blank to clear',
      400
    );
  }

  try {
    const repo = getAuthoritativeRepository();
    const project = await repo.updateProject(parsed.data.id, {
      ...(parsed.data.projectName !== undefined ? { project_name: parsed.data.projectName } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(fixedAmountRes.value !== undefined ? { fixed_amount: fixedAmountRes.value } : {}),
      ...(parsed.data.paymentInstructions !== undefined
        ? { payment_instructions: parsed.data.paymentInstructions?.trim() || null }
        : {}),
      ...(parsed.data.strictReceiverMatch !== undefined
        ? { strict_receiver_match: parsed.data.strictReceiverMatch }
        : {}),
      ...(parsed.data.googleSheetId !== undefined
        ? { google_sheet_id: parsed.data.googleSheetId?.trim() || null }
        : {}),
      ...(parsed.data.googleSheetTab !== undefined
        ? { google_sheet_tab: parsed.data.googleSheetTab?.trim() || null }
        : {}),
      ...(parsed.data.isActive !== undefined ? { is_active: parsed.data.isActive } : {}),
    });
    if (!project) return apiError('NOT_FOUND', 'Project not found', 404);
    return apiSuccess({ project }, 200);
  } catch (err) {
    console.error('[PATCH /api/admin/projects]', err);
    return apiError('INTERNAL_ERROR', 'Failed to update project', 500);
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await getAuthenticatedAdmin([AdminRole.ADMIN]);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin role required', 401);

  const id = await parseDeleteTargetId(request);
  if (!id) return apiError('VALIDATION_ERROR', 'Valid project UUID id is required', 400);

  try {
    const repo = getAuthoritativeRepository();
    const result = await repo.deleteProject(id);
    if (result === 'NOT_FOUND') return apiError('NOT_FOUND', 'Project not found', 404);
    if (result === 'HAS_RECORDS') {
      return apiError(
        'CONFLICT',
        'Cannot delete a project with existing orders or submissions. Disable it instead.',
        409
      );
    }
    return apiSuccess({ deleted: true, id }, 200);
  } catch (err) {
    console.error('[DELETE /api/admin/projects]', err);
    return apiError('INTERNAL_ERROR', 'Failed to delete project', 500);
  }
}
