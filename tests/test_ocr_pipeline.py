import io
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from ocr.image_preprocessing import preprocess_image
from ocr.roll_number_extractor import extract_and_validate_roll_numbers, validate_candidate_rows


def _make_sheet_image(text_lines):
    img = Image.new("RGB", (900, 420), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 44)
    except Exception:
        font = ImageFont.load_default()
    y = 50
    for line in text_lines:
        draw.text((60, y), line, fill=(10, 10, 10), font=font)
        y += 85
    return img


def test_preprocess_image_handles_rotation_and_grayscale():
    img = _make_sheet_image(["1, 10, 60, 119, 122"]).rotate(3, expand=True, fillcolor=(245, 245, 245))
    gray, meta = preprocess_image(img)
    assert gray.ndim == 2
    assert meta["processed_width"] >= 900
    assert meta["processed_height"] >= 300


def test_ocr_prn_extractor_flags_uncertain_and_collisions_without_silent_conversion():
    students = [
        {"id": 1, "serial_no": 1, "prn": "2124UMLF1001", "student_name": "Student 1", "is_locked": False},
        {"id": 2, "serial_no": 2, "prn": "2124UMLF1010", "student_name": "Student 10A", "is_locked": False},
        {"id": 3, "serial_no": 3, "prn": "2124UCEF1010", "student_name": "Student 10B", "is_locked": False},
        {"id": 4, "serial_no": 4, "prn": "2124UMLF1060", "student_name": "Student 60", "is_locked": False},
    ]
    detections = [
        {"text": "1, 10, 1O, 1, 999, 60?", "confidence": 0.95, "page": 1},
        {"text": "60", "confidence": 0.45, "page": 1},  # low confidence -> needs_review
    ]
    res = extract_and_validate_roll_numbers(detections, students, confidence_threshold=0.72)

    rows = res["rows"]
    by_ocr = [(r["ocr_result"], r["roll_number"], r["validation"]) for r in rows]

    assert ("1", "1", "valid") in by_ocr
    # "10" -> 1010 matches both 2124UMLF1010 and 2124UCEF1010 -> needs_review
    assert ("10", "10", "needs_review") in by_ocr
    # "1O" MUST NOT be silently converted to "10"
    assert ("1O", "1O", "needs_review") in by_ocr
    assert ("1", "1", "duplicate") in by_ocr
    assert ("999", "999", "invalid") in by_ocr
    assert ("60?", "60?", "needs_review") in by_ocr
    assert ("60", "60", "needs_review") in by_ocr

    # Teacher resolves '10' -> full PRN '2124UMLF1010' and corrects low-confidence '60'
    edited_rows = [
        {
            "row_id": r["row_id"],
            "roll_number": "2124UMLF1010" if r["ocr_result"] == "10" else ("60" if r["ocr_result"] == "60" else r["roll_number"]),
            "ocr_result": r["ocr_result"],
            "confidence": r["confidence"],
            "page": r["page"],
            "is_uncertain": r["is_uncertain"],
            "reason": r["reason"],
            "edited": r["ocr_result"] in ("10", "60"),
        }
        for r in rows
        if r["ocr_result"] not in ("1O", "60?")
    ]
    reval = validate_candidate_rows(edited_rows, students)
    assert reval["summary"]["valid"] == 3
    assert reval["summary"]["needs_review"] == 0


def test_ocr_endpoints_image_pdf_and_temp_cleanup(tmp_path, monkeypatch):
    db_file = tmp_path / "ocr_test.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    monkeypatch.setenv("OCR_ENGINE", "auto")

    if "main" in sys.modules:
        del sys.modules["main"]
    import main as app_main

    with TestClient(app_main.app) as client:
        rosters_res = client.get("/api/rosters")
        assert rosters_res.status_code == 200
        roster_id = rosters_res.json()[0]["id"]

        bad = client.post(
            "/api/ocr/extract",
            files={"file": ("notes.txt", b"1, 10, 60, 119, 122", "text/plain")},
            data={"roster_id": str(roster_id)},
        )
        assert bad.status_code == 400

        # Real PNG upload with student numbers 1, 10, 60, 119, 122 against the 103-student RAR reference
        img = _make_sheet_image(["1, 10, 60", "119, 122"])
        png_buf = io.BytesIO()
        img.save(png_buf, format="PNG")
        png_res = client.post(
            "/api/ocr/extract",
            files={"file": ("sheet.png", png_buf.getvalue(), "image/png")},
            data={"roster_id": str(roster_id), "match_mode": "prn_4digit", "retain_file": "false"},
        )
        assert png_res.status_code == 200, png_res.text
        png_data = png_res.json()
        assert png_data["temporary_file_deleted"] is True
        assert png_data["file_type"] == "image"
        assert png_data["preview_data_url"].startswith("data:image/png;base64,")
        extracted_vals = {r["roll_number"] for r in png_data["rows"]}
        assert {"1", "10", "60", "119", "122"}.issubset(extracted_vals)
        assert png_data["summary"]["valid"] + png_data["summary"]["needs_review"] >= 5

        # Real Scanned PDF upload
        pdf_buf = io.BytesIO()
        img.save(pdf_buf, format="PDF", resolution=200.0)
        pdf_res = client.post(
            "/api/ocr/extract",
            files={"file": ("sheet.pdf", pdf_buf.getvalue(), "application/pdf")},
            data={"roster_id": str(roster_id), "match_mode": "prn_4digit", "retain_file": "false"},
        )
        assert pdf_res.status_code == 200, pdf_res.text
        pdf_data = pdf_res.json()
        assert pdf_data["temporary_file_deleted"] is True
        assert pdf_data["file_type"] == "pdf"
        assert pdf_data["page_count"] == 1
        pdf_vals = {r["roll_number"] for r in pdf_data["rows"]}
        assert {"1", "10", "60", "119", "122"}.issubset(pdf_vals)
