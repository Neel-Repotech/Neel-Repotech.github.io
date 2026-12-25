# JobFlow AI — Auto-Updating Portfolio & Mobile Job Application Engine

Built for **Akash Neel** (`Neel-Repotech`) using a **100% free, zero-server** stack:

- **GitHub Pages (`https://neel-repotech.github.io`)** — Mobile-first portfolio that updates automatically twice daily with trending skills and personalized `?job=<JOB_ID>` recruiter views.
- **GitHub Actions (`.github/workflows/job-automation.yml`)** — Scheduled twice daily (**9:00 AM & 6:00 PM IST**) using free, legal public job APIs (Remotive, Arbeitnow, Jobicy, The Muse, plus optional Adzuna India).
- **Resume Optimization & ATS PDF Generator (`scripts/job_engine.py`)** — Scores each JD against verified skills from `data/master_profile.json`, reorders bullets/skills, writes a personalized cover letter (optional free Gemini API key or built-in deterministic mode), and renders a clean PDF via ReportLab.
- **Google Sheets + Drive + Gmail + Apps Script (`apps_script/JobFlowMobileApproval.gs`)** — Zero-cost replacement for paid WhatsApp Business API. Sends **one-tap mobile approval emails** (`Approve & Send`, `Save Gmail Draft`, `Skip`) directly to `akashrameshneel@gmail.com`, stores tailored PDFs in Google Drive, and logs every opening to Google Sheets.

## Connected Google Resources
- **Drive Folder (`JobFlow AI - Akash Neel`):** https://drive.google.com/drive/folders/1SCVSe-3JPifbbFAICSUso9d7QbImNxzv
- **Tailored Resumes Subfolder:** https://drive.google.com/drive/folders/1IEV21KKYJ7qnndWmmjGmZRwpx_q8vlw_
- **Google Sheet Control Center:** https://docs.google.com/spreadsheets/d/18ENI9fXFP8xWiP5jVFFsidhMIVc-iA2QcJewoDZnOXY/edit

## 3-Minute Mobile Activation Checklist
1. Open the Google Sheet → **Extensions → Apps Script**, paste `apps_script/JobFlowMobileApproval.gs`, and save.
2. In **Project Settings → Script Properties**, add:
   - `SHEET_ID` = `18ENI9fXFP8xWiP5jVFFsidhMIVc-iA2QcJewoDZnOXY`
   - `RESUMES_FOLDER_ID` = `1IEV21KKYJ7qnndWmmjGmZRwpx_q8vlw_`
   - `OWNER_EMAIL` = `akashrameshneel@gmail.com`
   - `APPROVAL_TOKEN` = *(any long random password you choose)*
3. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*) and copy the Web App URL.
4. In this GitHub repo → **Settings → Secrets and variables → Actions**, add:
   - `APPS_SCRIPT_WEBHOOK_URL` = *(the Web App URL)*
   - `APPS_SCRIPT_SECRET` = *(your `APPROVAL_TOKEN`)*
   - *(Optional)* `GEMINI_API_KEY` = free key from Google AI Studio for richer AI cover letters & summaries
   - *(Optional)* `ADZUNA_APP_ID` & `ADZUNA_APP_KEY` = free Adzuna India API credentials for extra Pune/India coverage
5. In **Settings → Pages**, set **Source** to **Deploy from a branch** → `main` / `/ (root)`.

## Safety Policy
- **Never cold-spams HR:** Every application pauses at `PENDING_APPROVAL` until you tap **Approve & Send** or **Save Gmail Draft** from your phone.
- **No fabricated HR emails:** Only verified emails published in the JD are auto-filled; otherwise the action creates a Gmail Draft with your tailored PDF attached so you can add a contact email or apply via the job link.
- **Strictly factual resumes:** All generated PDFs and cover letters draw strictly from verified data in `data/master_profile.json`.
