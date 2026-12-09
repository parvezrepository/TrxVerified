# TRXVERIFIED Google Apps Script Integration

## Setup Steps
1. Link your **Google Form** to a dedicated **Google Spreadsheet**.
2. Open **Extensions → Apps Script** inside that Spreadsheet.
3. Copy `SheetManager.gs`, `ApiClient.gs`, and `Code.gs` into the Apps Script project.
4. Configure **Project Settings → Script Properties**:
   - `BACKEND_URL`: `https://<your-vercel-domain>`
   - `WEBHOOK_SECRET`: Must match `APPS_SCRIPT_WEBHOOK_SECRET` in `apps/web/.env.local`
   - `DEFAULT_PROJECT_CODE`: e.g. `UNIV_FEST_2026`
   - `FIXED_AMOUNT` (optional): e.g. `500` (if omitted, the backend automatically uses the project's **Fixed Amount** configured in the Admin Panel `/projects`)
5. Run `setupSpreadsheetStructure()` once manually to initialize the 4 tabs (`Form Responses`, `Incoming Transactions`, `Verification Records`, `Summary`) and the 12 system-managed columns.
6. Add an **Installable Trigger**:
   - Function: `onFormSubmit`
   - Event source: `From spreadsheet`
   - Event type: `On form submit`
7. (Recommended) Add a **Time-driven Trigger** for `retryPendingSubmissions` every 5 minutes to automatically recover from temporary network outages without creating duplicates.
