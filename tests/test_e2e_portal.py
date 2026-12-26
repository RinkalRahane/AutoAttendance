import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
sys.path.insert(0, str(BACKEND_DIR))


TEST_PORTAL_HTML = """<!DOCTYPE html>
<html>
<head><title>TTM_AttendanceEntryPopup - Test Portal</title></head>
<body>
  <div id="ctl00_lblMessage" style="display:none;"></div>
  <span id="ctl00_cphPageContent_lblSubjectName">24UAMPC305 - Computer Vision</span>
  <span id="ctl00_cphPageContent_lblDivisionCode">TY AIML - A (Lecture)</span>
  <span id="ctl00_cphPageContent_lblAttendanceDate">21-12-2026</span>
  <span id="ctl00_cphPageContent_lblTimeTableTemplateSlot">12:30 PM - 01:25 PM</span>
  <span id="ctl00_cphPageContent_lblPlannedStaffName">Dr. Test Faculty</span>
  <input type="hidden" id="ctl00_cphPageContent_hfIsUseRollNo" value="true" />

  <form method="post" action="/attendance">
    <input type="text" id="ctl00_cphPageContent_txtActualStaffID" value="Dr. Test Faculty" />
    <select id="ctl00_cphPageContent_lstbLessonPlanTranID" multiple="multiple">
      <option value="37273" selected="selected">1 | Intro to CV</option>
    </select>
    <select id="ctl00_cphPageContent_ddlLessonPlanningStatusID">
      <option value="-99">Select</option>
      <option value="2" selected="selected">Completed</option>
    </select>
    <select id="ctl00_cphPageContent_ddlClassMode">
      <option value="-99">Select</option>
      <option value="Offline" selected="selected">Offline</option>
      <option value="Online">Online</option>
    </select>

    <div id="ctl00_cphPageContent_ValidationSummary1" class="alert alert-danger" style="display:none;"></div>

    <span id="ctl00_cphPageContent_lblPresentStudentsTop">1</span>
    <span id="ctl00_cphPageContent_lblAbsentStudentsTop">2</span>

    <table id="tblStudentRollNoList">
      <thead>
        <tr><th></th><th>Registration No.</th><th>Student</th><th>Division</th></tr>
      </thead>
      <tbody>
        <tr class="gradeX odd">
          <td>
            <span class="chkRollNo"><input id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_chkRollNo" name="chk_0" type="checkbox" checked="checked" /></span>
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_hfRollNo" value="1" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_hfStudentID" value="101" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_hfAttendanceTranID" value="9001" />
          </td>
          <td><span id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_lblEnrollmentNo">2124UMLF1001</span></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_hlStudentName">STUDENT ONE</a></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl00_hlDivisionID">TY AIML - A</a></td>
        </tr>
        <tr class="gradeX danger even">
          <td>
            <span class="chkRollNo"><input id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_chkRollNo" name="chk_1" type="checkbox" /></span>
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_hfRollNo" value="2" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_hfStudentID" value="102" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_hfAttendanceTranID" value="9002" />
          </td>
          <td><span id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_lblEnrollmentNo">2124UMLF1002</span></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_hlStudentName">STUDENT TWO</a></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl01_hlDivisionID">TY AIML - A</a></td>
        </tr>
        <tr class="gradeX danger odd">
          <td>
            <span class="chkRollNo"><input id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_chkRollNo" name="chk_2" type="checkbox" /></span>
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_hfRollNo" value="3" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_hfStudentID" value="103" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_hfAttendanceTranID" value="9003" />
          </td>
          <td><span id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_lblEnrollmentNo">2124UMLF1003</span></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_hlStudentName">STUDENT THREE</a></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl02_hlDivisionID">TY AIML - A</a></td>
        </tr>
        <tr class="gradeX danger even">
          <td>
            <span id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_lblLock" data-original-title="Kindly Pay the pending fees.">LOCK</span>
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_hfRollNo" value="4" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_hfStudentID" value="104" />
            <input type="hidden" id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_hfAttendanceTranID" value="9004" />
          </td>
          <td><span id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_lblEnrollmentNo">2124UMLF1004</span></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_hlStudentName">STUDENT FOUR LOCKED</a></td>
          <td><a id="ctl00_cphPageContent_rpStudentRollNoList_ctl03_hlDivisionID">TY AIML - A</a></td>
        </tr>
      </tbody>
    </table>

    <input type="submit" id="ctl00_cphPageContent_btnSaveStudentRollNoList" value="Save" />
  </form>
  <script>
    function NoOfCheckBoxChecked() {
      const chks = document.querySelectorAll('.chkRollNo input[type="checkbox"]');
      let p = 0, a = 0;
      chks.forEach(c => c.checked ? p++ : a++);
      document.getElementById('ctl00_cphPageContent_lblPresentStudentsTop').textContent = p;
      document.getElementById('ctl00_cphPageContent_lblAbsentStudentsTop').textContent = a;
    }
  </script>
</body>
</html>
"""

SAVED_HTML = """<!DOCTYPE html>
<html>
<head><title>TTM_AttendanceEntryPopup - Saved</title></head>
<body>
  <div id="ctl00_lblMessage" class="alert alert-success">Attendance saved successfully (test session).</div>
</body>
</html>
"""

LOGIN_HTML = """<!DOCTYPE html>
<html>
<head><title>Portal Login</title></head>
<body>
  <form>
    <input type="text" name="username" />
    <input type="password" name="password" />
    <button type="submit">Login</button>
  </form>
</body>
</html>
"""


class MockPortalHandler(BaseHTTPRequestHandler):
    last_post_body = ""

    def log_message(self, format, *args):
        pass

    def do_GET(self):
        if self.path == "/login":
            body = LOGIN_HTML.encode("utf-8")
        else:
            body = TEST_PORTAL_HTML.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        MockPortalHandler.last_post_body = self.rfile.read(length).decode("utf-8", errors="replace")
        body = SAVED_HTML.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture()
def mock_portal_url():
    server = ThreadingHTTPServer(("127.0.0.1", 0), MockPortalHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{port}"
    server.shutdown()


def test_full_end_to_end_workflow(tmp_path, monkeypatch, mock_portal_url):
    db_file = tmp_path / "test_attendance.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    monkeypatch.setenv("PLAYWRIGHT_HEADLESS", "true")
    monkeypatch.setenv("PLAYWRIGHT_CHANNEL", "chrome")

    # Import main after env vars are set
    if "main" in sys.modules:
        del sys.modules["main"]
    import main as app_main

    with TestClient(app_main.app) as client:
        # 1. Open login page first -> verify login detection
        res = client.post("/api/portal/open", json={"url": f"{mock_portal_url}/login"})
        assert res.status_code == 200, res.text
        assert res.json()["browser_open"] is True

        insp = client.post("/api/portal/inspect")
        assert insp.status_code == 200
        assert insp.json()["inspection"]["is_login_page"] is True
        assert insp.json()["inspection"]["supported_attendance_page"] is False

        # 2. Navigate to attendance page (simulating teacher completed login)
        res = client.post("/api/portal/open", json={"url": f"{mock_portal_url}/attendance"})
        assert res.status_code == 200, res.text

        insp = client.post("/api/portal/inspect")
        assert insp.status_code == 200
        insp_data = insp.json()["inspection"]
        assert insp_data["supported_attendance_page"] is True
        assert insp_data["student_count"] == 4
        assert insp_data["checkbox_count"] == 3
        assert insp_data["locked_count"] == 1

        # 3. Sync roster from portal
        sync_res = client.post("/api/portal/sync-roster", json={"label": ""})
        assert sync_res.status_code == 200
        roster_id = sync_res.json()["roster"]["id"]
        assert sync_res.json()["roster"]["student_count"] == 4

        # 4. Prepare attendance using student numbers (2 -> 1002, 3 -> 1003, duplicate 2, invalid 99)
        prep_res = client.post(
            "/api/attendance/prepare",
            json={
                "roster_id": roster_id,
                "portal_url": f"{mock_portal_url}/attendance",
                "subject": "24UAMPC305 - Computer Vision",
                "class_name": "TY AIML - A (Lecture)",
                "lecture_date": "2026-12-21",
                "lecture_slot": "12:30 PM - 01:25 PM",
                "raw_roll_input": "2, 3\n2 99",
                "match_mode": "prn_4digit",
            },
        )
        assert prep_res.status_code == 200
        session = prep_res.json()
        session_id = session["id"]
        assert session["present_count"] == 2
        assert session["absent_count"] == 1
        assert session["locked_count"] == 1
        assert session["invalid_rolls"] == ["99"]
        assert session["duplicate_rolls"] == ["2"]

        # 5. Compare with portal -> student 1 (portal checked vs prepared absent) & 2,3 should be mismatches!
        comp_res = client.post(f"/api/portal/compare/{session_id}")
        assert comp_res.status_code == 200
        comp = comp_res.json()
        assert comp["summary"]["mismatches"] == 3
        assert comp["summary"]["locked"] == 1
        matched_by_prn = {r["prn"]: r["matched_token"] for r in comp["rows"]}
        assert matched_by_prn["2124UMLF1002"] == "2 → 1002"
        assert matched_by_prn["2124UMLF1003"] == "3 → 1003"

        # 6. Submission without explicit confirmation must fail
        unconfirmed = client.post(
            f"/api/portal/submit/{session_id}", json={"confirmed": False}
        )
        assert unconfirmed.status_code == 400

        # 7. Confirmed submission -> applies checkboxes and clicks Save -> verifies confirmation!
        sub_res = client.post(
            f"/api/portal/submit/{session_id}", json={"confirmed": True}
        )
        assert sub_res.status_code == 200
        sub_data = sub_res.json()
        assert sub_data["submitted"] is True
        assert "saved successfully" in sub_data["message"].lower()

        # Verify POST body actually had chk_1 & chk_2 checked and chk_0 unchecked!
        posted = parse_qs(MockPortalHandler.last_post_body)
        assert "chk_0" not in posted
        assert "chk_1" in posted
        assert "chk_2" in posted

        # 8. Verify history in SQLite reflects confirmed submission
        hist_res = client.get("/api/history")
        assert hist_res.status_code == 200
        history = hist_res.json()
        assert len(history) == 1
        assert history[0]["status"] == "submitted"
        assert history[0]["present_count"] == 2
        assert history[0]["absent_count"] == 1


def test_rar_reference_autoseed_manual_correction_and_unsupported_portal(tmp_path, monkeypatch, mock_portal_url):
    db_file = tmp_path / "test_attendance_2.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    monkeypatch.setenv("PLAYWRIGHT_HEADLESS", "true")
    monkeypatch.setenv("PLAYWRIGHT_CHANNEL", "chrome")

    if "main" in sys.modules:
        del sys.modules["main"]
    import main as app_main

    with TestClient(app_main.app) as client:
        # Initial reference roster is loaded automatically from Auto attendance.rar -> TTM_AttendanceEntryPopup.htm
        rosters_res = client.get("/api/rosters")
        assert rosters_res.status_code == 200
        rosters = rosters_res.json()
        assert len(rosters) == 1
        rar_roster = rosters[0]
        assert rar_roster["source"] == "rar_reference"
        assert rar_roster["student_count"] == 103
        assert rar_roster["expected_total_count"] == 103
        assert rar_roster["is_complete_snapshot"] is True
        assert rar_roster["locked_count"] == 15

        prep = client.post(
            "/api/attendance/prepare",
            json={
                "roster_id": rar_roster["id"],
                "portal_url": f"{mock_portal_url}/login",
                "subject": rar_roster["subject"],
                "class_name": rar_roster["class_name"],
                "lecture_date": rar_roster["detected_date"],
                "raw_roll_input": "1, 10, 60, 119, 122",
                "match_mode": "prn_4digit",
            },
        )
        assert prep.status_code == 200
        session = prep.json()
        assert session["present_count"] == 5
        assert session["absent_count"] == 83
        assert session["locked_count"] == 15
        assert session["ambiguous_matches"] == []

        # Manual correction: mark student 1 (row 0: 2124UCEF1116) present
        first_student_id = session["entries"][0]["student_id"]
        patched = client.patch(
            f"/api/attendance/sessions/{session['id']}/entries",
            json={"updates": [{"student_id": first_student_id, "prepared_status": "present"}]},
        )
        assert patched.status_code == 200
        assert patched.json()["present_count"] == 6
        assert patched.json()["absent_count"] == 82

        # Attempting submission on a login/unsupported page must NOT claim success
        client.post("/api/portal/open", json={"url": f"{mock_portal_url}/login"})
        comp_login = client.post(f"/api/portal/compare/{session['id']}")
        assert comp_login.status_code == 400
        assert "portal access error" in comp_login.json()["detail"].lower()

        sub = client.post(f"/api/portal/submit/{session['id']}", json={"confirmed": True})
        assert sub.status_code == 200
        assert sub.json()["submitted"] is False
        assert sub.json()["supported"] is False
        assert sub.json()["session"]["status"] == "unsupported"
