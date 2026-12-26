# Attendance Entry Assistant

A standalone web application that helps authorized faculty prepare student attendance locally using roll numbers, review discrepancies, and submit verified attendance to the official college attendance portal through their own authenticated browser session.

## Project Structure

```text
attendance-entry-assistant/
  frontend/                 # React + Vite editorial UI (5-page workflow)
  backend/
    main.py                 # FastAPI REST API
    attendance_processor.py # Roll-number tokenization, matching & portal HTML parsing
    database.py             # SQLite persistence for RAR/portal student lists, sessions & history
    browser_automation.py   # Playwright controller for teacher-authenticated portal sessions
    ocr/
      ocr_processor.py      # Upload validation, OCR engine orchestration, temp cleanup
      image_preprocessing.py# Grayscale, contrast (CLAHE), denoising, skew correction
      pdf_processor.py      # Scanned PDF to page-image conversion (pdf2image / pypdfium2)
      roll_number_extractor.py # Roll-number cleaning, uncertainty flagging & roster validation
    requirements.txt
    .env.example
  portal_reference/         # Untouched reference archive extracted from Auto attendance.rar
  tests/                    # Unit, integration, OCR, and Playwright E2E tests
```

## Reference Portal Findings (`TTM_AttendanceEntryPopup.htm`)

Inspecting the supplied GNUMS ASP.NET WebForms attendance popup revealed:
- Student rows live inside `#tblStudentRollNoList` (`tbody tr`) with registration numbers in `[id$="_lblEnrollmentNo"]`, student names in `[id$="_hlStudentName"]`, and division/batch in `[id$="_hlDivisionID"]`.
- Present vs. Absent is represented by a checkbox (`input[id$="_chkRollNo"]`): checked = Present, unchecked (with `danger` class on `<tr>`) = Absent.
- Some rows (e.g., pending fees) render a lock icon (`[id$="_lblLock"]`) with no checkbox; those rows cannot be ticked on the portal.
- `hfIsUseRollNo` can be `false` (leaving `hfRollNo` blank and displaying only Registration No.), so Attendance Entry Assistant supports both exact `Roll No. / Registration No.` matching and explicit `Table Serial No. (1..N)` matching.
- Submission uses `#ctl00_cphPageContent_btnSaveStudentRollNoList` (`vgSaveStudentRollNoList`), which also requires `Actual Staff`, `Lesson Planning`, `Planning Status`, and `Class Mode`.

## Setup

### 1. Backend (Python + FastAPI + Playwright)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
playwright install chromium
copy .env.example .env
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

## Safety & Authentication Rules

- The application never collects, asks for, or stores teacher passwords.
- Playwright launches a visible browser window (`PLAYWRIGHT_HEADLESS=false`) so the teacher logs in directly and handles any MFA/CAPTCHA.
- Attendance is prepared locally first, compared side-by-side against the live portal page, and submitted **only** after explicit teacher confirmation.
- Submission status is marked `Submitted (Confirmed)` only when the portal returns an explicit confirmation or redirect/close signal.

## Running Tests

```powershell
cd backend
pytest ..\tests -v
```
