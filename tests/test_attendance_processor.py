import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from attendance_processor import (
    parse_portal_html,
    process_attendance,
    to_four_digit_prn_suffix,
    tokenize_prn_inputs,
)


def test_tokenize_and_four_digit_suffix_conversion():
    raw = "1, 10  56\n60\t119; 122,"
    assert tokenize_prn_inputs(raw) == ["1", "10", "56", "60", "119", "122"]
    assert to_four_digit_prn_suffix("1") == "1001"
    assert to_four_digit_prn_suffix("2") == "1002"
    assert to_four_digit_prn_suffix("10") == "1010"
    assert to_four_digit_prn_suffix("12") == "1012"
    assert to_four_digit_prn_suffix("60") == "1060"
    assert to_four_digit_prn_suffix("119") == "1119"
    assert to_four_digit_prn_suffix("122") == "1122"
    assert to_four_digit_prn_suffix("0") == ""


def test_four_digit_suffix_matching_duplicates_locked_and_collisions():
    students = [
        {"id": 1, "serial_no": 1, "prn": "2124UMLF1001", "student_name": "Student 1", "division": "A", "is_locked": False},
        {"id": 2, "serial_no": 2, "prn": "2124UMLF1010", "student_name": "Student 10A", "division": "A", "is_locked": False},
        {"id": 3, "serial_no": 3, "prn": "2124UCEF1010", "student_name": "Student 10B", "division": "A", "is_locked": False},
        {"id": 4, "serial_no": 4, "prn": "2124UMLF1060", "student_name": "Student 60", "division": "A", "is_locked": False},
        {"id": 5, "serial_no": 5, "prn": "2124UMLF1114", "student_name": "Student Locked", "division": "A", "is_locked": True, "lock_reason": "Pending fees"},
    ]

    # 1 -> 1001 (unique), 60 -> 1060 (unique), 114 -> 1114 (locked), 10 -> 1010 (collision -> unresolved), 0 & 999 -> invalid
    res = process_attendance(students, "1, 1, 60, 114, 10, 0, 999")
    assert res["present_count"] == 2
    assert res["absent_count"] == 2
    assert res["locked_count"] == 1
    assert res["duplicate_rolls"] == ["1"]
    assert res["invalid_rolls"] == ["0", "999"]
    assert res["locked_matched_rolls"] == ["114"]
    assert len(res["ambiguous_matches"]) == 1
    assert res["ambiguous_matches"][0]["token"] == "10"
    assert res["ambiguous_matches"][0]["target_suffix"] == "1010"
    assert res["ambiguous_matches"][0]["status"] == "unresolved"
    assert res["ambiguous_matches"][0]["resolved"] is False
    assert [c["prn"] for c in res["ambiguous_matches"][0]["candidates"]] == [
        "2124UMLF1010",
        "2124UCEF1010",
    ]


def test_required_student_numbers_against_rar_reference_html():
    ref_htm = (
        Path(__file__).resolve().parent.parent
        / "portal_reference"
        / "Auto attendance"
        / "TTM_AttendanceEntryPopup.htm"
    )
    parsed = parse_portal_html(ref_htm.read_text(encoding="utf-8", errors="replace"))
    meta = parsed["metadata"]
    students = [dict(s, id=i + 1) for i, s in enumerate(parsed["students"])]

    assert meta["subject"] == "24UAMPC305 - Computer Vision"
    assert meta["expected_total_count"] == 103
    assert meta["is_complete_snapshot"] is True
    assert len(students) == 103

    # Test student numbers: 1, 10, 60, 119, 122 (plus locked 114 and invalid 999)
    res = process_attendance(students, "1, 10, 60, 119, 122, 114, 999")
    assert res["present_count"] == 5
    assert res["absent_count"] == 83
    assert res["locked_count"] == 15
    assert res["invalid_rolls"] == ["999"]
    assert res["locked_matched_rolls"] == ["114"]
    assert res["ambiguous_matches"] == []

    present_prns = {e["prn"] for e in res["entries"] if e["prepared_status"] == "present"}
    assert present_prns == {
        "2124UMLF1001",
        "2124UMLF1010",
        "2124UMLF1060",
        "2124UMLM1119",
        "2124UMLF1122",
    }
    # Verify student 1 did NOT match any other PRN ending in 1 (e.g. 2124UMLM1111)
    assert "2124UMLM1111" not in present_prns
