import { z } from 'zod';

const ServerEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  APPS_SCRIPT_WEBHOOK_SECRET: z.string().min(16).optional(),
  GOOGLE_SHEETS_SPREADSHEET_ID: z.string().min(1).optional(),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().email().optional(),
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().min(1).optional(),
  MATCHING_TIME_WINDOW_HOURS: z.coerce.number().int().positive().default(72),
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

/** Parses and returns validated environment variables without throwing at import time. */
export function getServerEnv(): ServerEnv {
  return ServerEnvSchema.parse(process.env);
}

/** Checks whether live Supabase server credentials are configured. */
export function hasSupabaseConfig(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

/**
 * Checks whether live Google Sheets API service account credentials are configured.
 * GOOGLE_SHEETS_SPREADSHEET_ID is optional when submissions provide their own google_sheet_id.
 */
export function hasGoogleSheetsConfig(): boolean {
  return Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
  );
}
