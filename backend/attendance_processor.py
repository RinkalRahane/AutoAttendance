import re
from typing import Any, Dict, List, Tuple

from bs4 import BeautifulSoup


def _ddmmyyyy_to_iso(date_str: str) -> str:
    m = re.match(r"^\s*(\d{2})-(\d{2})-(\d{4})\s*$", date_str or "")
    if not m:
        return ""
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}"


def tokenize_prn_inputs(raw_input: str) -> List[str]:
    """Split PRN / student-number input on commas, spaces, tabs, semicolons, and new lines."""
    if not raw_input or not raw_input.strip():
        return []
    tokens = re.split(r"[\s,;]+", raw_input.strip())
    return [t.strip() for t in tokens if t.strip()]


def extract_prn_last4(prn: str) -> str:
    """Extract the complete last 4 digits of a student's full PRN."""
    clean = (prn or "").strip()
    m = re.search(r"(\d{4})$", clean)
    if m:
        return m.group(1)
    digits = "".join(c for c in clean if c.isdigit())
    return digits[-4:] if len(digits) >= 4 else ""


def to_four_digit_prn_suffix(token: str) -> str:
    """
    Convert an entered student number (1..999) into its 4-digit PRN suffix by adding 1000
    (e.g., 1 -> '1001', 10 -> '1010', 60 -> '1060', 119 -> '1119', 122 -> '1122').
    If a 4-digit suffix ('1000'..'9999') is entered directly, return it as-is.
    Returns '' for invalid/out-of-range inputs (e.g., 0 or non-numeric).
    """
    clean = token.strip()
    if not re.fullmatch(r"\d+", clean):
        return ""
    num = int(clean)
    if 1 <= num <= 999:
        return str(num + 1000)
    if len(clean) == 4 and 1000 <= num <= 9999:
        return clean
    return ""


def find_prn_matches(token: str, students: List[Dict[str, Any]]) -> Tuple[List[int], str]:
    """
    Match entered student number or full PRN against student records using the complete
    4-digit PRN suffix (student_number + 1000 vs last 4 digits of PRN).
    Never uses last 1, 2, or 3 digit matching.
    Returns (matching_student_indices, resolved_4_digit_suffix_or_prn).
    """
    clean = token.strip()
    if not clean:
        return [], ""

    upper = clean.upper()

    # 1. Exact full PRN match (e.g. '2124UMLF1001')
    exact_hits = [
        idx
        for idx, st in enumerate(students)
        if str(st.get("prn") or st.get("registration_no") or "").strip().upper() == upper
    ]
    if exact_hits:
        return exact_hits, extract_prn_last4(clean) or upper

    # 2. Student number -> 4-digit PRN suffix (n + 1000) compared against last 4 digits of PRN
    target_suffix = to_four_digit_prn_suffix(clean)
    if not target_suffix:
        return [], ""

    suffix_hits: List[int] = []
    for idx, st in enumerate(students):
        prn = str(st.get("prn") or st.get("registration_no") or "").strip()
        last4 = extract_prn_last4(prn)
        if last4 and last4 == target_suffix:
            suffix_hits.append(idx)

    return suffix_hits, target_suffix


def process_attendance(
    students: List[Dict[str, Any]],
    raw_roll_input: str,
    match_mode: str = "prn_4digit",
) -> Dict[str, Any]:
    """
    Convert entered student numbers (e.g. 1, 10, 60, 119, 122) into 4-digit PRN suffixes
    by adding 1000, compare against the last 4 digits of each student's complete PRN,
    mark uniquely matched editable students Present, and keep remaining students Absent.
    """
    tokens = tokenize_prn_inputs(raw_roll_input)

    matched_indices: Dict[int, str] = {}
    invalid_rolls: List[str] = []
    invalid_seen = set()
    duplicate_rolls: List[str] = []
    locked_matched_rolls: List[str] = []
    ambiguous_matches: List[Dict[str, Any]] = []
    seen_ambiguous_keys = set()
    seen_raw_tokens = set()

    for tok in tokens:
        tok_key = tok.strip().upper()
        hits, target_suffix = find_prn_matches(tok, students)

        if len(hits) == 0:
            if tok_key in seen_raw_tokens:
                duplicate_rolls.append(tok)
            else:
                seen_raw_tokens.add(tok_key)
            if tok_key not in invalid_seen:
                invalid_seen.add(tok_key)
                invalid_rolls.append(tok)
            continue

        if len(hits) > 1:
            amb_key = target_suffix or tok_key
            if amb_key in seen_ambiguous_keys:
                duplicate_rolls.append(tok)
                continue
            seen_ambiguous_keys.add(amb_key)
            seen_raw_tokens.add(tok_key)
            candidates = []
            for idx in hits:
                st = students[idx]
                prn = str(st.get("prn") or st.get("registration_no") or "").strip()
                candidates.append(
                    {
                        "student_id": st["id"],
                        "serial_no": int(st.get("serial_no") or (idx + 1)),
                        "prn": prn,
                        "student_name": str(st.get("student_name") or "").strip(),
                        "division": str(st.get("division") or "").strip(),
                        "is_locked": bool(st.get("is_locked")),
                        "lock_reason": str(st.get("lock_reason") or "").strip(),
                    }
                )
            ambiguous_matches.append(
                {
                    "token": tok,
                    "target_suffix": target_suffix,
                    "status": "unresolved",
                    "candidates": candidates,
                    "resolved": False,
                    "selected_student_ids": [],
                }
            )
            continue

        # Unique match (len(hits) == 1)
        matched_idx = hits[0]
        seen_raw_tokens.add(tok_key)
        if matched_idx in matched_indices:
            duplicate_rolls.append(tok)
            continue

        matched_label = (
            f"{tok} → {target_suffix}"
            if target_suffix and tok.strip() != target_suffix and re.fullmatch(r"\d+", tok.strip())
            else (target_suffix or tok)
        )
        matched_indices[matched_idx] = matched_label
        if students[matched_idx].get("is_locked"):
            locked_matched_rolls.append(tok)

    entries: List[Dict[str, Any]] = []
    present_count = 0
    absent_count = 0
    locked_count = 0

    for idx, st in enumerate(students):
        is_locked = bool(st.get("is_locked"))
        if is_locked:
            status = "locked"
            locked_count += 1
        elif idx in matched_indices:
            status = "present"
            present_count += 1
        else:
            status = "absent"
            absent_count += 1

        prn = str(st.get("prn") or st.get("registration_no") or "").strip()
        last4 = extract_prn_last4(prn)

        entries.append(
            {
                "student_id": st["id"],
                "serial_no": int(st.get("serial_no") or (idx + 1)),
                "roll_no": "",
                "prn": prn,
                "registration_no": prn,
                "prn_suffix_4": last4,
                "student_name": str(st.get("student_name") or "").strip(),
                "division": str(st.get("division") or "").strip(),
                "is_locked": is_locked,
                "lock_reason": str(st.get("lock_reason") or "").strip(),
                "prepared_status": status,
                "matched_token": matched_indices.get(idx, ""),
                "manually_corrected": False,
                "portal_checkbox_id": str(st.get("portal_checkbox_id") or "").strip(),
            }
        )

    return {
        "total_students": len(students),
        "present_count": present_count,
        "absent_count": absent_count,
        "locked_count": locked_count,
        "invalid_rolls": invalid_rolls,
        "duplicate_rolls": duplicate_rolls,
        "locked_matched_rolls": locked_matched_rolls,
        "ambiguous_matches": ambiguous_matches,
        "short_suffix_warnings": [],
        "entries": entries,
    }


def parse_portal_html(html_text: str) -> Dict[str, Any]:
    """
    Parse a GNUMS TTM_AttendanceEntryPopup HTML document into metadata and student rows,
    using complete PRNs ([id$='_lblEnrollmentNo']) as the primary student identifier.
    """
    soup = BeautifulSoup(html_text, "html.parser")

    def _text(selector: str) -> str:
        el = soup.select_one(selector)
        return el.get_text(" ", strip=True) if el else ""

    def _val(selector: str) -> str:
        el = soup.select_one(selector)
        return (el.get("value") or "").strip() if el else ""

    subject = _text("#ctl00_cphPageContent_lblSubjectName")
    class_name = _text("#ctl00_cphPageContent_lblDivisionCode")
    lecture_date_raw = _text("#ctl00_cphPageContent_lblAttendanceDate")
    time_slot = _text("#ctl00_cphPageContent_lblTimeTableTemplateSlot")
    is_use_roll_no = _val("#ctl00_cphPageContent_hfIsUseRollNo").lower() == "true"

    expected_total_count = 0
    total_hf_val = _val("#hfTotalStudentsCount") or _val("#ctl00_cphPageContent_hfTotalStudentsCount")
    if total_hf_val.isdigit():
        expected_total_count = int(total_hf_val)
    else:
        lbl_students = _text("#ctl00_cphPageContent_lblNoOfStudents")
        m_cnt = re.search(r"(\d+)", lbl_students)
        if m_cnt:
            expected_total_count = int(m_cnt.group(1))

    table = soup.select_one("#tblStudentRollNoList")
    if not table:
        raise ValueError("Could not find #tblStudentRollNoList in the HTML file.")

    students: List[Dict[str, Any]] = []
    rows = table.select("tbody tr") or table.select("tr")
    serial = 0
    for tr in rows:
        if tr.find("th"):
            continue
        serial += 1

        chk = tr.select_one("input[id$='_chkRollNo']")
        lock_el = tr.select_one("[id$='_lblLock']")
        is_locked = lock_el is not None and chk is None
        lock_reason = ""
        if lock_el is not None:
            lock_reason = (
                lock_el.get("data-original-title")
                or lock_el.get("title")
                or "Locked on portal"
            ).strip()

        enroll_el = tr.select_one("[id$='_lblEnrollmentNo']")
        prn = enroll_el.get_text(strip=True) if enroll_el else ""

        name_el = tr.select_one("[id$='_hlStudentName']")
        if name_el:
            student_name = " ".join(name_el.get_text(" ", strip=True).split())
        else:
            tds = tr.find_all("td")
            student_name = tds[2].get_text(" ", strip=True) if len(tds) > 2 else f"Student {serial}"

        div_el = tr.select_one("[id$='_hlDivisionID']")
        division = div_el.get_text(" ", strip=True) if div_el else ""

        email_el = tr.select_one(".lblEmail")
        email = email_el.get_text(strip=True) if email_el else ""

        stu_hf = tr.select_one("input[id$='_hfStudentID']")
        tran_hf = tr.select_one("input[id$='_hfAttendanceTranID']")

        portal_status = (
            "locked"
            if is_locked
            else ("present" if (chk and chk.has_attr("checked")) else "absent")
        )

        last4 = extract_prn_last4(prn)

        students.append(
            {
                "serial_no": serial,
                "roll_no": "",
                "prn": prn,
                "registration_no": prn,
                "prn_suffix_4": last4,
                "student_name": student_name,
                "division": division,
                "email": email,
                "is_locked": is_locked,
                "lock_reason": lock_reason,
                "portal_checkbox_id": chk.get("id", "") if chk else "",
                "portal_student_id": (stu_hf.get("value") or "").strip() if stu_hf else "",
                "portal_attendance_tran_id": (tran_hf.get("value") or "").strip() if tran_hf else "",
                "current_portal_status": portal_status,
            }
        )

    if not students:
        raise ValueError("No student rows were found inside #tblStudentRollNoList.")

    if expected_total_count <= 0:
        expected_total_count = len(students)

    is_complete_snapshot = len(students) >= expected_total_count

    return {
        "metadata": {
            "subject": subject,
            "class_name": class_name,
            "lecture_date": lecture_date_raw,
            "lecture_date_iso": _ddmmyyyy_to_iso(lecture_date_raw),
            "time_slot": time_slot,
            "is_use_roll_no": is_use_roll_no,
            "expected_total_count": expected_total_count,
            "extracted_count": len(students),
            "is_complete_snapshot": is_complete_snapshot,
        },
        "students": students,
    }
