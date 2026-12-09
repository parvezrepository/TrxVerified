import { google, type sheets_v4 } from 'googleapis';

export interface CellUpdate {
  rowNumber: number; // 1-based row index
  colNumber: number; // 1-based column index
  value: string | number;
}

export interface SheetsGateway {
  readRows(tabName: string): Promise<string[][]>;
  ensureHeaders(tabName: string, requiredHeaders: string[]): Promise<Map<string, number>>;
  batchUpdateCells(tabName: string, updates: CellUpdate[]): Promise<void>;
  appendRows(tabName: string, rows: Array<Array<string | number>>): Promise<void>;
}

/** Resolves a SheetsGateway for a target spreadsheet ID (or default spreadsheet when omitted). */
export type SheetsGatewayResolver = (spreadsheetId?: string | null) => SheetsGateway | null;

/** Converts 1-based column number to A1 notation column letters (1 -> A, 27 -> AA). */
export function colIndexToA1(colNumber: number): string {
  let n = colNumber;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function escapeTabName(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

/**
 * Production Google Sheets API v4 gateway authenticated via Service Account credentials.
 */
export class GoogleSheetsGateway implements SheetsGateway {
  private readonly sheets: sheets_v4.Sheets;
  private knownTabs: Set<string> | null = null;
  private readonly headerCache = new Map<
    string,
    { map: Map<string, number>; expiresAt: number }
  >();

  constructor(
    private readonly spreadsheetId: string,
    serviceAccountEmail: string,
    privateKeyPem: string
  ) {
    const auth = new google.auth.JWT({
      email: serviceAccountEmail,
      key: privateKeyPem.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    this.sheets = google.sheets({ version: 'v4', auth });
  }

  async readRows(tabName: string): Promise<string[][]> {
    const res = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${escapeTabName(tabName)}!A1:ZZ`,
    });
    return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? '')));
  }

  async ensureHeaders(tabName: string, requiredHeaders: string[]): Promise<Map<string, number>> {
    const now = Date.now();
    const cached = this.headerCache.get(tabName);
    if (
      cached &&
      cached.expiresAt > now &&
      requiredHeaders.every((req) => cached.map.has(req))
    ) {
      return new Map(cached.map);
    }

    if (!this.knownTabs) {
      const meta = await this.sheets.spreadsheets.get({
        spreadsheetId: this.spreadsheetId,
        fields: 'sheets.properties.title',
      });
      this.knownTabs = new Set(
        (meta.data.sheets ?? [])
          .map((s) => s.properties?.title)
          .filter((t): t is string => Boolean(t))
      );
    }

    if (!this.knownTabs.has(tabName)) {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          requests: [{ addSheet: { properties: { title: tabName } } }],
        },
      });
      this.knownTabs.add(tabName);
    }

    // Read only row 1 (header row) rather than the entire sheet
    const headerRes = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${escapeTabName(tabName)}!1:1`,
    });
    const headerRow = (headerRes.data.values?.[0] ?? []).map((c) => String(c ?? ''));
    const headerMap = new Map<string, number>();
    let maxCol = 0;

    headerRow.forEach((h, idx) => {
      const trimmed = h.trim();
      if (trimmed) {
        headerMap.set(trimmed, idx + 1);
        maxCol = idx + 1;
      }
    });

    const updates: CellUpdate[] = [];
    for (const req of requiredHeaders) {
      if (!headerMap.has(req)) {
        maxCol += 1;
        headerMap.set(req, maxCol);
        updates.push({ rowNumber: 1, colNumber: maxCol, value: req });
      }
    }

    if (updates.length > 0) {
      await this.batchUpdateCells(tabName, updates);
    }

    this.headerCache.set(tabName, {
      map: new Map(headerMap),
      expiresAt: now + 5 * 60_000,
    });

    return headerMap;
  }

  async batchUpdateCells(tabName: string, updates: CellUpdate[]): Promise<void> {
    if (updates.length === 0) return;
    await this.sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: updates.map((u) => ({
          range: `${escapeTabName(tabName)}!${colIndexToA1(u.colNumber)}${u.rowNumber}`,
          values: [[u.value]],
        })),
      },
    });
  }

  async appendRows(tabName: string, rows: Array<Array<string | number>>): Promise<void> {
    if (rows.length === 0) return;
    await this.sheets.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${escapeTabName(tabName)}!A1`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: rows },
    });
  }
}

/**
 * Deterministic in-memory Sheets gateway for tests and failure-simulation scenarios.
 */
export class InMemorySheetsGateway implements SheetsGateway {
  public tabs = new Map<string, string[][]>();
  public simulateFailureMessage: string | null = null;

  private checkFailure() {
    if (this.simulateFailureMessage) {
      throw new Error(this.simulateFailureMessage);
    }
  }

  async readRows(tabName: string): Promise<string[][]> {
    this.checkFailure();
    return (this.tabs.get(tabName) ?? []).map((r) => [...r]);
  }

  async ensureHeaders(tabName: string, requiredHeaders: string[]): Promise<Map<string, number>> {
    this.checkFailure();
    const rows = this.tabs.get(tabName) ?? [];
    if (rows.length === 0) rows.push([]);
    const headerRow = rows[0]!;
    const map = new Map<string, number>();

    headerRow.forEach((h, i) => {
      if (h.trim()) map.set(h.trim(), i + 1);
    });

    for (const h of requiredHeaders) {
      if (!map.has(h)) {
        headerRow.push(h);
        map.set(h, headerRow.length);
      }
    }

    this.tabs.set(tabName, rows);
    return map;
  }

  async batchUpdateCells(tabName: string, updates: CellUpdate[]): Promise<void> {
    this.checkFailure();
    const rows = this.tabs.get(tabName) ?? [];
    for (const u of updates) {
      while (rows.length < u.rowNumber) rows.push([]);
      const row = rows[u.rowNumber - 1]!;
      while (row.length < u.colNumber) row.push('');
      row[u.colNumber - 1] = String(u.value);
    }
    this.tabs.set(tabName, rows);
  }

  async appendRows(tabName: string, newRows: Array<Array<string | number>>): Promise<void> {
    this.checkFailure();
    const rows = this.tabs.get(tabName) ?? [];
    for (const r of newRows) {
      rows.push(r.map((v) => String(v)));
    }
    this.tabs.set(tabName, rows);
  }
}

/**
 * Multi-spreadsheet registry of InMemorySheetsGateway instances for tests.
 */
export class MultiMemorySheetsGatewayRegistry {
  public readonly gateways = new Map<string, InMemorySheetsGateway>();

  constructor(private readonly defaultSpreadsheetId = 'DEFAULT_SHEET') {}

  getOrCreate(spreadsheetId?: string | null): InMemorySheetsGateway {
    const id = spreadsheetId?.trim() || this.defaultSpreadsheetId;
    let gw = this.gateways.get(id);
    if (!gw) {
      gw = new InMemorySheetsGateway();
      this.gateways.set(id, gw);
    }
    return gw;
  }

  resolve: SheetsGatewayResolver = (spreadsheetId?: string | null) => {
    const id = spreadsheetId?.trim() || this.defaultSpreadsheetId;
    return this.getOrCreate(id);
  };
}
