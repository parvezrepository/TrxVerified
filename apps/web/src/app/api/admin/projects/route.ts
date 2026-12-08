import { AdminRole, ProjectCreateSchema } from '@trxverified/shared';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedAdmin } from '@/lib/auth/supabase';
import { getAuthoritativeRepository } from '@/lib/db';
import { apiError, apiSuccess } from '@/lib/http/response';

const ProjectPatchSchema = z.object({
  id: z.string().uuid(),
  projectName: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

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

  try {
    const repo = getAuthoritativeRepository();
    const project = await repo.createProject({
      project_name: parsed.data.projectName,
      project_code: parsed.data.projectCode.toUpperCase(),
      description: parsed.data.description ?? null,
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

  try {
    const repo = getAuthoritativeRepository();
    const project = await repo.updateProject(parsed.data.id, {
      ...(parsed.data.projectName !== undefined ? { project_name: parsed.data.projectName } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.isActive !== undefined ? { is_active: parsed.data.isActive } : {}),
    });
    if (!project) return apiError('NOT_FOUND', 'Project not found', 404);
    return apiSuccess({ project }, 200);
  } catch (err) {
    console.error('[PATCH /api/admin/projects]', err);
    return apiError('INTERNAL_ERROR', 'Failed to update project', 500);
  }
}
