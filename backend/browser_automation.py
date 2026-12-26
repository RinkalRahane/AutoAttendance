import asyncio
import re
from typing import Any, Dict, List, Optional, Tuple

from playwright.async_api import Browser, BrowserContext, Frame, Page, Playwright, async_playwright


class BrowserConnectionError(RuntimeError):
    """Raised when the Playwright browser session is not open or disconnected."""


class PortalAccessError(RuntimeError):
    """Raised when the open browser tab cannot access a supported attendance page."""


def _ddmmyyyy_to_iso(date_str: str) -> str:
    m = re.match(r"^\s*(\d{2})-(\d{2})-(\d{4})\s*$", date_str or "")
    if not m:
        return ""
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}"


class PortalAutomationManager:
    """
    Manages a teacher-controlled Playwright browser session.
    Never collects or stores credentials and never bypasses authentication, CAPTCHA, or MFA.
    """

    def __init__(
        self,
        headless: bool = False,
        channel: str = "",
        timeout_ms: int = 20000,
    ):
        self.headless = headless
        self.channel = channel.strip()
        self.timeout_ms = timeout_ms
        self._lock = asyncio.Lock()
        self._playwright: Optional[Playwright] = None
        self._browser: Optional[Browser] = None
        self._context: Optional[BrowserContext] = None
        self._last_inspection: Optional[Dict[str, Any]] = None

    def _is_browser_alive(self) -> bool:
        if not self._browser or not self._context:
            return False
        try:
            return self._browser.is_connected() and any(
                not p.is_closed() for p in self._context.pages
            )
        except Exception:
            return False

    async def get_status(self) -> Dict[str, Any]:
        if not self._is_browser_alive():
            return {
                "browser_open": False,
                "current_url": "",
                "page_title": "",
                "last_inspection": None,
            }
        page, _ = await self._find_target_page_and_frame()
        url = ""
        title = ""
        if page and not page.is_closed():
            url = page.url
            try:
                title = await page.title()
            except Exception:
                title = ""
        return {
            "browser_open": True,
            "current_url": url,
            "page_title": title,
            "last_inspection": self._last_inspection,
        }

    async def open_portal(self, url: str) -> Dict[str, Any]:
        async with self._lock:
            if not self._is_browser_alive():
                await self._cleanup_locked()
                self._playwright = await async_playwright().start()
                launch_kwargs: Dict[str, Any] = {"headless": self.headless}
                candidates: List[Optional[str]] = []
                if self.channel:
                    candidates.append(self.channel)
                for fallback in ("chrome", "msedge", None):
                    if fallback not in candidates:
                        candidates.append(fallback)

                last_err: Optional[Exception] = None
                for ch in candidates:
                    try:
                        kw = dict(launch_kwargs)
                        if ch:
                            kw["channel"] = ch
                        self._browser = await self._playwright.chromium.launch(**kw)
                        break
                    except Exception as exc:
                        last_err = exc
                        self._browser = None
                if not self._browser:
                    raise RuntimeError(f"Could not launch any Chromium/Chrome/Edge browser: {last_err}")

                self._context = await self._browser.new_context(viewport={"width": 1320, "height": 860})
                page = await self._context.new_page()
            else:
                open_pages = [p for p in self._context.pages if not p.is_closed()]
                page = open_pages[-1] if open_pages else await self._context.new_page()

            await page.goto(url, wait_until="domcontentloaded", timeout=self.timeout_ms)
            try:
                await page.bring_to_front()
            except Exception:
                pass

            self._last_inspection = None
            return await self.get_status()

    async def close(self) -> Dict[str, Any]:
        async with self._lock:
            await self._cleanup_locked()
            return await self.get_status()

    async def _cleanup_locked(self) -> None:
        self._last_inspection = None
        if self._context:
            try:
                await self._context.close()
            except Exception:
                pass
            self._context = None
        if self._browser:
            try:
                await self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._playwright:
            try:
                await self._playwright.stop()
            except Exception:
                pass
            self._playwright = None

    async def _find_target_page_and_frame(self) -> Tuple[Optional[Page], Optional[Frame]]:
        if not self._context:
            return None, None
        open_pages = [p for p in self._context.pages if not p.is_closed()]
        if not open_pages:
            return None, None

        # Prefer whichever page/frame contains the attendance entry table (#tblStudentRollNoList)
        for page in reversed(open_pages):
            for frame in page.frames:
                try:
                    count = await frame.locator("#tblStudentRollNoList").count()
                    if count > 0:
                        return page, frame
                except Exception:
                    continue

        latest_page = open_pages[-1]
        return latest_page, latest_page.main_frame

    async def inspect_portal(self) -> Dict[str, Any]:
        if not self._is_browser_alive():
            raise BrowserConnectionError(
                "Playwright browser is not open or was closed. Open the portal on Page 3 (Portal Connection) and sign in first."
            )

        page, frame = await self._find_target_page_and_frame()
        if not page or not frame:
            raise BrowserConnectionError(
                "No active browser tab found in Playwright. Re-open the portal on Page 3."
            )

        try:
            data = await frame.evaluate(
            """() => {
                const text = (sel) => {
                    const el = document.querySelector(sel);
                    return el ? el.innerText.replace(/\\s+/g, ' ').trim() : '';
                };
                const val = (sel) => {
                    const el = document.querySelector(sel);
                    return el ? (el.value || '').trim() : '';
                };

                const hasPassword = !!document.querySelector('input[type="password"]');
                const hasCaptcha = !!(
                    document.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*="recaptcha"], iframe[src*="turnstile"]')
                );

                const table = document.querySelector('#tblStudentRollNoList');
                const saveMain = document.querySelector('#ctl00_cphPageContent_btnSaveStudentRollNoList');
                const saveAlt = document.querySelector('#ctl00_cphPageContent_btnSave');

                let studentCount = 0;
                let checkboxCount = 0;
                let checkedCount = 0;
                let lockedCount = 0;

                if (table) {
                    const rows = Array.from(table.querySelectorAll('tbody tr, tr')).filter(tr => !tr.querySelector('th'));
                    studentCount = rows.length;
                    for (const tr of rows) {
                        const chk = tr.querySelector('input[id$="_chkRollNo"], input[type="checkbox"]');
                        const lock = tr.querySelector('[id$="_lblLock"]');
                        if (chk) {
                            checkboxCount++;
                            if (chk.checked) checkedCount++;
                        } else if (lock) {
                            lockedCount++;
                        }
                    }
                }

                // Required fields on GNUMS attendance popup (vgSaveStudentRollNoList)
                const missingRequired = [];
                const staffTxt = document.querySelector('#ctl00_cphPageContent_txtActualStaffID');
                if (staffTxt && !staffTxt.value.trim()) missingRequired.push('Actual Staff');

                const lpMulti = document.querySelector('#ctl00_cphPageContent_lstbLessonPlanTranID');
                if (lpMulti) {
                    const selectedOpts = Array.from(lpMulti.options).filter(o => o.selected);
                    if (selectedOpts.length === 0) missingRequired.push('Lesson Planning');
                }

                const lpStatus = document.querySelector('#ctl00_cphPageContent_ddlLessonPlanningStatusID');
                if (lpStatus && (!lpStatus.value || lpStatus.value === '-99')) {
                    missingRequired.push('Planning Status');
                }

                const classMode = document.querySelector('#ctl00_cphPageContent_ddlClassMode');
                if (classMode) {
                    if (!classMode.value || classMode.value === '-99') {
                        missingRequired.push('Class Mode');
                    } else if (classMode.value === 'Online') {
                        const classUrl = document.querySelector('#ctl00_cphPageContent_txtClassURL');
                        if (classUrl && !classUrl.value.trim()) {
                            missingRequired.push('Class URL (required for Online mode)');
                        }
                    }
                }

                return {
                    url: window.location.href,
                    title: document.title,
                    hasPassword,
                    hasCaptcha,
                    hasTable: !!table,
                    hasSaveButton: !!(saveMain || saveAlt),
                    saveButtonSelector: saveMain
                        ? '#ctl00_cphPageContent_btnSaveStudentRollNoList'
                        : (saveAlt ? '#ctl00_cphPageContent_btnSave' : ''),
                    studentCount,
                    checkboxCount,
                    checkedCount,
                    lockedCount,
                    missingRequired,
                    metadata: {
                        subject: text('#ctl00_cphPageContent_lblSubjectName'),
                        class_name: text('#ctl00_cphPageContent_lblDivisionCode'),
                        lecture_date: text('#ctl00_cphPageContent_lblAttendanceDate'),
                        time_slot: text('#ctl00_cphPageContent_lblTimeTableTemplateSlot'),
                        planned_staff: text('#ctl00_cphPageContent_lblPlannedStaffName'),
                        is_use_roll_no: val('#ctl00_cphPageContent_hfIsUseRollNo').toLowerCase() === 'true',
                    },
                };
            }"""
        )
        except Exception as exc:
            msg = str(exc)
            if "Target" in msg and "closed" in msg.lower():
                raise BrowserConnectionError(
                    "The browser tab or popup closed while inspecting. Re-open the attendance page in the Playwright browser."
                ) from exc
            raise PortalAccessError(
                f"Could not read the active portal page (it may still be loading or navigating): {msg}"
            ) from exc

        warnings: List[str] = []
        if data["hasCaptcha"]:
            warnings.append("CAPTCHA / anti-bot verification detected; complete it directly in the browser.")
        if data["hasTable"] and not data["hasSaveButton"]:
            warnings.append("Student table was found, but the Save button selector was not detected.")
        if data["missingRequired"]:
            warnings.append(
                "Portal required fields currently unselected: " + ", ".join(data["missingRequired"])
            )

        metadata = data["metadata"]
        metadata["lecture_date_iso"] = _ddmmyyyy_to_iso(metadata.get("lecture_date", ""))

        supported = bool(data["hasTable"] and data["hasSaveButton"] and data["studentCount"] > 0)
        inspection = {
            "url": data["url"],
            "title": data["title"],
            "is_login_page": bool(data["hasPassword"] and not data["hasTable"]),
            "has_captcha": bool(data["hasCaptcha"]),
            "supported_attendance_page": supported,
            "save_button_selector": data["saveButtonSelector"],
            "student_count": data["studentCount"],
            "checkbox_count": data["checkboxCount"],
            "checked_count": data["checkedCount"],
            "locked_count": data["lockedCount"],
            "missing_required_fields": data["missingRequired"],
            "required_fields_ok": len(data["missingRequired"]) == 0,
            "metadata": metadata,
            "warnings": warnings,
        }
        self._last_inspection = inspection
        return {"inspection": inspection, "status": await self.get_status()}

    async def extract_live_students(self) -> Dict[str, Any]:
        insp_res = await self.inspect_portal()
        inspection = insp_res["inspection"]
        if not inspection["supported_attendance_page"]:
            if inspection.get("is_login_page"):
                raise PortalAccessError(
                    "Portal is still on the login page. Sign in directly in the Playwright browser and open the attendance entry page before comparing."
                )
            raise PortalAccessError(
                f"Active browser page ({inspection.get('url') or 'unknown URL'}) does not contain the attendance table (#tblStudentRollNoList). Navigate to the lecture attendance popup first."
            )

        _, frame = await self._find_target_page_and_frame()
        if not frame:
            raise BrowserConnectionError("No active portal frame found.")

        rows = await frame.evaluate(
            """() => {
                const table = document.querySelector('#tblStudentRollNoList');
                if (!table) return [];
                const trs = Array.from(table.querySelectorAll('tbody tr, tr')).filter(tr => !tr.querySelector('th'));
                return trs.map((tr, idx) => {
                    const chk = tr.querySelector('input[id$="_chkRollNo"], input[type="checkbox"]');
                    const lock = tr.querySelector('[id$="_lblLock"]');
                    const isLocked = !!lock && !chk;
                    const lockReason = lock
                        ? (lock.getAttribute('data-original-title') || lock.getAttribute('title') || 'Locked on portal').trim()
                        : '';
                    const rollSpan = tr.querySelector('.lblRollNos');
                    const rollHf = tr.querySelector('input[id$="_hfRollNo"]');
                    const rollNo = rollSpan
                        ? rollSpan.innerText.trim()
                        : (rollHf ? (rollHf.value || '').trim() : '');
                    const enrollEl = tr.querySelector('[id$="_lblEnrollmentNo"]');
                    const regNo = enrollEl ? enrollEl.innerText.trim() : '';
                    const nameEl = tr.querySelector('[id$="_hlStudentName"]');
                    const tds = tr.querySelectorAll('td');
                    const studentName = nameEl
                        ? nameEl.innerText.replace(/\\s+/g, ' ').trim()
                        : (tds[2] ? tds[2].innerText.replace(/\\s+/g, ' ').trim() : `Student ${idx + 1}`);
                    const divEl = tr.querySelector('[id$="_hlDivisionID"]');
                    const division = divEl ? divEl.innerText.replace(/\\s+/g, ' ').trim() : '';
                    const emailEl = tr.querySelector('.lblEmail');
                    const email = emailEl ? emailEl.innerText.trim() : '';
                    const stuHf = tr.querySelector('input[id$="_hfStudentID"]');
                    const tranHf = tr.querySelector('input[id$="_hfAttendanceTranID"]');

                    return {
                        serial_no: idx + 1,
                        roll_no: '',
                        prn: regNo,
                        registration_no: regNo,
                        student_name: studentName,
                        division,
                        email,
                        is_locked: isLocked,
                        lock_reason: lockReason,
                        portal_checkbox_id: chk ? chk.id : '',
                        portal_student_id: stuHf ? (stuHf.value || '').trim() : '',
                        portal_attendance_tran_id: tranHf ? (tranHf.value || '').trim() : '',
                        portal_status: isLocked ? 'locked' : (chk && chk.checked ? 'present' : 'absent'),
                    };
                });
            }"""
        )
        return {"inspection": inspection, "students": rows}

    async def apply_entries_to_portal(
        self, entries: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        insp_res = await self.inspect_portal()
        inspection = insp_res["inspection"]
        if not inspection["supported_attendance_page"]:
            return {
                "supported": False,
                "applied_count": 0,
                "mismatches": [],
                "message": "The current portal page does not expose the expected attendance table and Save button.",
            }

        _, frame = await self._find_target_page_and_frame()
        if not frame:
            raise RuntimeError("No active portal frame found.")

        payload = [
            {
                "portal_checkbox_id": e.get("portal_checkbox_id") or "",
                "prn": (e.get("prn") or e.get("registration_no") or "").strip(),
                "prepared_status": e.get("prepared_status"),
            }
            for e in entries
        ]

        result = await frame.evaluate(
            """(preparedList) => {
                const table = document.querySelector('#tblStudentRollNoList');
                if (!table) return { ok: false, reason: 'Table missing' };
                const trs = Array.from(table.querySelectorAll('tbody tr, tr')).filter(tr => !tr.querySelector('th'));

                const byChkId = new Map();
                const byPrn = new Map();

                for (const tr of trs) {
                    const chk = tr.querySelector('input[id$="_chkRollNo"], input[type="checkbox"]');
                    const lock = tr.querySelector('[id$="_lblLock"]');
                    const regEl = tr.querySelector('[id$="_lblEnrollmentNo"]');
                    const prn = regEl ? regEl.innerText.trim().toUpperCase() : '';
                    const info = { tr, chk, isLocked: !!lock && !chk };
                    if (chk && chk.id) byChkId.set(chk.id, info);
                    if (prn) byPrn.set(prn, info);
                }

                let updated = 0;
                const notFound = [];
                const skippedLocked = [];

                for (const item of preparedList) {
                    let row = null;
                    if (item.portal_checkbox_id && byChkId.has(item.portal_checkbox_id)) {
                        row = byChkId.get(item.portal_checkbox_id);
                    } else if (item.prn && byPrn.has(item.prn.toUpperCase())) {
                        row = byPrn.get(item.prn.toUpperCase());
                    }

                    if (!row) {
                        notFound.push(item.prn || '?');
                        continue;
                    }
                    if (row.isLocked || !row.chk) {
                        skippedLocked.push(item.prn || '?');
                        continue;
                    }

                    const shouldCheck = item.prepared_status === 'present';
                    row.chk.checked = shouldCheck;
                    if (shouldCheck) {
                        row.chk.setAttribute('checked', 'checked');
                        row.tr.classList.remove('danger');
                        if (row.chk.parentElement && row.chk.parentElement.tagName === 'SPAN') {
                            row.chk.parentElement.classList.add('checked');
                        }
                    } else {
                        row.chk.removeAttribute('checked');
                        row.tr.classList.add('danger');
                        if (row.chk.parentElement && row.chk.parentElement.tagName === 'SPAN') {
                            row.chk.parentElement.classList.remove('checked');
                        }
                    }
                    updated++;
                }

                if (typeof window.NoOfCheckBoxChecked === 'function') {
                    window.NoOfCheckBoxChecked();
                }

                return {
                    ok: true,
                    updated,
                    notFound,
                    skippedLocked,
                };
            }""",
            payload,
        )

        return {
            "supported": bool(result.get("ok")),
            "applied_count": result.get("updated", 0),
            "not_found": result.get("notFound", []),
            "skipped_locked": result.get("skippedLocked", []),
            "message": (
                f"Applied attendance marks to {result.get('updated', 0)} student checkboxes in the portal browser."
            ),
        }

    async def submit_portal_form(self) -> Dict[str, Any]:
        insp_res = await self.inspect_portal()
        inspection = insp_res["inspection"]
        if not inspection["supported_attendance_page"]:
            return {
                "submitted": False,
                "supported": False,
                "message": "Portal page does not support automated attendance submission.",
            }

        if not inspection["required_fields_ok"]:
            missing = ", ".join(inspection["missing_required_fields"])
            return {
                "submitted": False,
                "supported": True,
                "message": f"Cannot submit yet: required portal fields are unselected ({missing}). Select them in the portal browser first.",
            }

        page, frame = await self._find_target_page_and_frame()
        if not page or not frame:
            raise RuntimeError("No active portal page/frame found.")

        save_sel = inspection["save_button_selector"]
        pre_url = page.url
        dialogs: List[Dict[str, str]] = []

        async def _on_dialog(dialog):
            dialogs.append({"type": dialog.type, "message": dialog.message})
            try:
                if dialog.type == "confirm":
                    await dialog.accept()
                else:
                    await dialog.dismiss()
            except Exception:
                pass

        page.on("dialog", _on_dialog)
        try:
            await frame.locator(save_sel).first.click(timeout=10000)
            # Wait briefly for ASP.NET postback / UpdatePanel / navigation / popup close
            await asyncio.sleep(2.0)
            if not page.is_closed():
                try:
                    await page.wait_for_load_state("networkidle", timeout=5000)
                except Exception:
                    pass
        finally:
            try:
                page.remove_listener("dialog", _on_dialog)
            except Exception:
                pass

        # Check 1: Popup closed after clicking Save (common for popup attendance pages)
        if page.is_closed():
            return {
                "submitted": True,
                "supported": True,
                "message": "Portal closed the attendance popup after Save, indicating submission completed.",
            }

        # Check 2: Alert dialog with error or confirmation
        for d in dialogs:
            msg_low = d["message"].lower()
            if d["type"] == "alert" and any(k in msg_low for k in ["not found", "error", "select", "enter", "invalid", "fail"]):
                return {
                    "submitted": False,
                    "supported": True,
                    "message": f"Portal rejected submission with alert: {d['message']}",
                }
            if any(k in msg_low for k in ["saved", "success", "submitted", "updated"]):
                return {
                    "submitted": True,
                    "supported": True,
                    "message": f"Portal confirmed via dialog: {d['message']}",
                }

        # Check 3: Inspect live DOM after postback for validation errors or confirmation banners
        post_check = await frame.evaluate(
            """() => {
                const errSummary = document.querySelector('#ctl00_cphPageContent_ValidationSummary1');
                const errSummaryVisible = errSummary && getComputedStyle(errSummary).display !== 'none' && errSummary.innerText.trim();

                const visibleErrors = [];
                document.querySelectorAll('span[style*="Red"], span[style*="red"], .alert-danger').forEach(el => {
                    const txt = el.innerText.trim();
                    if (txt && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden') {
                        visibleErrors.push(txt);
                    }
                });

                const successTexts = [];
                document.querySelectorAll('.alert-success, .toast-success, .bootbox-body, #ctl00_lblMessage, .sweet-alert p').forEach(el => {
                    const txt = el.innerText.trim();
                    if (txt && getComputedStyle(el).display !== 'none') {
                        successTexts.push(txt);
                    }
                });

                return {
                    currentUrl: window.location.href,
                    errSummaryVisible: errSummaryVisible || '',
                    visibleErrors,
                    successTexts,
                };
            }"""
        )

        if post_check["errSummaryVisible"] or post_check["visibleErrors"]:
            errs = "; ".join(
                ([post_check["errSummaryVisible"]] if post_check["errSummaryVisible"] else [])
                + post_check["visibleErrors"]
            )
            return {
                "submitted": False,
                "supported": True,
                "message": f"Portal validation error after Save: {errs}",
            }

        if post_check["successTexts"]:
            return {
                "submitted": True,
                "supported": True,
                "message": "Portal confirmed: " + "; ".join(post_check["successTexts"]),
            }

        if post_check["currentUrl"] != pre_url and "Popup" not in post_check["currentUrl"]:
            return {
                "submitted": True,
                "supported": True,
                "message": f"Portal redirected after Save to {post_check['currentUrl']}.",
            }

        return {
            "submitted": False,
            "supported": True,
            "message": (
                "Save button was clicked, but the portal did not return an explicit confirmation "
                "message or redirect. Please verify the status directly in the open browser window."
            ),
        }
