import React, { useRef, useState } from 'react';
import { api } from '../api';

const OCR_STATUS_BADGE = {
  valid: 'badge-present',
  invalid: 'badge-absent',
  duplicate: 'badge-locked',
  needs_review: 'badge-locked',
  locked: 'badge-locked',
};

const OCR_STATUS_LABEL = {
  valid: 'Valid PRN',
  invalid: 'Unmatched',
  duplicate: 'Duplicate',
  needs_review: 'Needs Review',
  locked: 'Locked',
};

export default function WorkspacePage({
  workspace,
  setWorkspace,
  rosters,
  selectedRosterId,
  onPrepared,
  portalStatus,
  onNavigate,
}) {
  const [inputMode, setInputMode] = useState('manual'); // 'manual' | 'ocr'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // OCR state
  const ocrInputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [ocrFile, setOcrFile] = useState(null);
  const [ocrFilePreview, setOcrFilePreview] = useState('');
  const [retainOcrFile, setRetainOcrFile] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('idle'); // 'idle' | 'processing' | 'done' | 'error'
  const [ocrError, setOcrError] = useState('');
  const [ocrResult, setOcrResult] = useState(null);
  const [ocrRows, setOcrRows] = useState([]);
  const [ocrSummary, setOcrSummary] = useState(null);
  const [ocrConfirmed, setOcrConfirmed] = useState(false);
  const [newManualPrn, setNewManualPrn] = useState('');

  const uniqueSubjects = Array.from(
    new Set(rosters.map((r) => r.subject).filter(Boolean))
  );
  const uniqueClasses = Array.from(
    new Set(rosters.map((r) => r.class_name).filter(Boolean))
  );

  const handleFieldChange = (field, value) => {
    setWorkspace((prev) => ({ ...prev, [field]: value }));
  };

  const handleSelectOcrFile = async (file) => {
    if (!file) return;
    setOcrError('');
    setOcrConfirmed(false);
    setOcrFile(file);

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png')) {
      setOcrFilePreview(URL.createObjectURL(file));
    } else {
      setOcrFilePreview('');
    }

    setOcrStatus('processing');
    try {
      const res = await api.extractOcrSheet(file, {
        rosterId: selectedRosterId,
        matchMode: 'prn_suffix',
        retainFile: retainOcrFile,
      });
      setOcrResult(res);
      setOcrRows(res.rows || []);
      setOcrSummary(res.summary || null);
      if (res.preview_data_url) {
        setOcrFilePreview(res.preview_data_url);
      }
      setOcrStatus('done');
    } catch (err) {
      setOcrStatus('error');
      setOcrError(
        `${err.message} You can switch to Option A (Enter PRN Suffixes) to continue manually.`
      );
    }
  };

  const revalidateOcrRows = async (nextRows) => {
    setOcrRows(nextRows);
    setOcrConfirmed(false);
    try {
      const validated = await api.validateOcrRows({
        roster_id: selectedRosterId ? Number(selectedRosterId) : null,
        match_mode: 'prn_suffix',
        rows: nextRows.map((r) => ({
          row_id: r.row_id,
          roll_number: r.roll_number,
          ocr_result: r.ocr_result,
          confidence: r.confidence,
          page: r.page || 1,
          is_uncertain: Boolean(r.is_uncertain),
          reason: r.reason || '',
          edited: Boolean(r.edited),
        })),
      });
      setOcrRows(validated.rows);
      setOcrSummary(validated.summary);
    } catch (err) {
      setOcrError(err.message);
    }
  };

  const handleOcrRowChange = (rowId, newVal) => {
    const updated = ocrRows.map((r) =>
      r.row_id === rowId
        ? { ...r, roll_number: newVal, edited: true, is_uncertain: false }
        : r
    );
    revalidateOcrRows(updated);
  };

  const handleRemoveOcrRow = (rowId) => {
    revalidateOcrRows(ocrRows.filter((r) => r.row_id !== rowId));
  };

  const handleAddOcrRow = () => {
    const trimmed = newManualPrn.trim();
    if (!trimmed) return;
    const updated = [
      ...ocrRows,
      {
        row_id: `manual-${Date.now()}`,
        roll_number: trimmed,
        ocr_result: '(manual add)',
        confidence: null,
        page: 1,
        is_uncertain: false,
        reason: '',
        edited: true,
      },
    ];
    setNewManualPrn('');
    revalidateOcrRows(updated);
  };

  const handlePrepare = async (e) => {
    e.preventDefault();
    setError('');

    if (!selectedRosterId) {
      setError(
        'No student records are loaded yet. Connect to the official portal first or verify the backend is running.'
      );
      return;
    }

    let prnTextToPrepare = workspace.rollInput;

    if (inputMode === 'ocr') {
      if (ocrStatus !== 'done' || !ocrResult) {
        setError('Upload and process an attendance sheet first, or switch to Option A.');
        return;
      }
      if (ocrRows.length === 0) {
        setError(
          'No PRN entries are present in the verification table. Add PRN suffixes or use Option A.'
        );
        return;
      }
      const unresolved = ocrRows.filter((r) => r.validation === 'needs_review');
      if (unresolved.length > 0) {
        setError(
          `${unresolved.length} extracted value(s) still require review. Enter a specific PRN suffix or full PRN, or remove the row before preparing attendance.`
        );
        return;
      }
      if (!ocrConfirmed) {
        setError('Please confirm that you have verified the OCR-extracted PRN entries.');
        return;
      }
      prnTextToPrepare = ocrRows
        .map((r) => (r.registration_no || r.roll_number || '').trim())
        .filter(Boolean)
        .join(', ');
      setWorkspace((prev) => ({ ...prev, rollInput: prnTextToPrepare }));
    }

    setBusy(true);
    try {
      const session = await api.prepareAttendance({
        roster_id: Number(selectedRosterId),
        portal_url: workspace.portalUrl.trim(),
        subject: workspace.subject.trim(),
        class_name: workspace.className.trim(),
        lecture_date: workspace.lectureDate,
        lecture_slot: workspace.lectureSlot.trim(),
        raw_roll_input: prnTextToPrepare,
        match_mode: 'prn_suffix',
      });
      onPrepared(session);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Attendance Workspace</h2>
          <p className="page-subtitle">
            Enter lecture details and mark present students using PRNs or last 2–3 digits of PRNs.
          </p>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={() => onNavigate('portal')}
          >
            {portalStatus.browser_open ? 'Manage Portal Browser' : 'Connect to Official Portal'}
          </button>
        </div>
      </div>

      {error && (
        <div className="notice notice-danger">
          <div className="notice-title">Action Required</div>
          {error}
        </div>
      )}

      <form onSubmit={handlePrepare} className="panel">
        <div className="panel-header">
          <h3 className="panel-title">Lecture &amp; PRN Input</h3>
          <div className="mode-switch" role="tablist" aria-label="PRN input method">
            <button
              type="button"
              className={`mode-btn ${inputMode === 'manual' ? 'active' : ''}`}
              onClick={() => setInputMode('manual')}
            >
              Option A: Enter PRN Suffixes
            </button>
            <button
              type="button"
              className={`mode-btn ${inputMode === 'ocr' ? 'active' : ''}`}
              onClick={() => setInputMode('ocr')}
            >
              Option B: Upload Attendance Sheet
            </button>
          </div>
        </div>

        <div className="panel-body">
          <div className="form-grid">
            <div className="field field-full">
              <label className="label" htmlFor="portal-url">
                Official Portal URL
              </label>
              <input
                id="portal-url"
                type="url"
                className="input mono"
                placeholder="https://ums.sanjivani.edu.in/..."
                value={workspace.portalUrl}
                onChange={(e) => handleFieldChange('portalUrl', e.target.value)}
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="subject-input">
                Subject
              </label>
              <input
                id="subject-input"
                list="subject-suggestions"
                className="input"
                placeholder="e.g. 24UAMPC305 - Computer Vision"
                value={workspace.subject}
                onChange={(e) => handleFieldChange('subject', e.target.value)}
                required
              />
              <datalist id="subject-suggestions">
                {uniqueSubjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div className="field">
              <label className="label" htmlFor="class-input">
                Class / Division
              </label>
              <input
                id="class-input"
                list="class-suggestions"
                className="input"
                placeholder="e.g. TY AIML - A (Lecture)"
                value={workspace.className}
                onChange={(e) => handleFieldChange('className', e.target.value)}
                required
              />
              <datalist id="class-suggestions">
                {uniqueClasses.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div className="field">
              <label className="label" htmlFor="lecture-date">
                Lecture Date
              </label>
              <input
                id="lecture-date"
                type="date"
                className="input"
                value={workspace.lectureDate}
                onChange={(e) => handleFieldChange('lectureDate', e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="lecture-slot">
                Lecture / Time Slot <span className="label-hint">(optional)</span>
              </label>
              <input
                id="lecture-slot"
                type="text"
                className="input"
                placeholder="e.g. 12:30 PM - 01:25 PM"
                value={workspace.lectureSlot}
                onChange={(e) => handleFieldChange('lectureSlot', e.target.value)}
              />
            </div>

            {/* Option A: Manual Student Number Input */}
            {inputMode === 'manual' && (
              <div className="field field-full">
                <label className="label" htmlFor="prn-input">
                  Present Student Numbers (1–122){' '}
                  <span className="label-hint">
                    Supports commas, spaces, and new lines (e.g. 1, 10, 56, 75, 119, 122)
                  </span>
                </label>
                <textarea
                  id="prn-input"
                  className="textarea textarea-mono"
                  placeholder="Enter student numbers (e.g. 1, 10, 56, 75, 119, 122)"
                  value={workspace.rollInput}
                  onChange={(e) => handleFieldChange('rollInput', e.target.value)}
                />
              </div>
            )}

            {/* Option B: OCR Upload & Verification */}
            {inputMode === 'ocr' && (
              <div className="field field-full">
                <label className="label">
                  Upload Attendance Sheet{' '}
                  <span className="label-hint">JPG, JPEG, PNG, or scanned PDF (max 15 MB)</span>
                </label>

                <div
                  className={`dropzone ${dragging ? 'dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleSelectOcrFile(file);
                  }}
                  onClick={() => ocrInputRef.current?.click()}
                >
                  <input
                    ref={ocrInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf"
                    style={{ display: 'none' }}
                    onChange={(e) => handleSelectOcrFile(e.target.files?.[0])}
                  />
                  <div className="dropzone-title">
                    {ocrFile ? `Selected: ${ocrFile.name}` : 'Drag and drop attendance sheet here'}
                  </div>
                  <div className="label-hint" style={{ marginBottom: '8px' }}>
                    Temporary uploaded files are deleted automatically after processing.
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      ocrInputRef.current?.click();
                    }}
                  >
                    Browse Files
                  </button>
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginTop: '6px',
                    fontSize: '12px',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={retainOcrFile}
                    onChange={(e) => setRetainOcrFile(e.target.checked)}
                  />
                  <span>Retain uploaded sheet securely (unchecked = delete after processing)</span>
                </label>

                {ocrStatus === 'processing' && (
                  <div className="notice notice-info" style={{ marginTop: '10px', marginBottom: 0 }}>
                    <div className="notice-title">Processing Attendance Sheet</div>
                    Extracting PRNs from the uploaded document...
                  </div>
                )}

                {ocrStatus === 'error' && ocrError && (
                  <div className="notice notice-danger" style={{ marginTop: '10px', marginBottom: 0 }}>
                    <div className="notice-title">OCR Extraction Failed</div>
                    {ocrError}
                  </div>
                )}

                {ocrFilePreview && (
                  <div style={{ marginTop: '10px' }}>
                    <div className="label" style={{ marginBottom: '4px' }}>
                      Uploaded Sheet Preview{' '}
                      {ocrResult?.page_count > 1 ? `(Page 1 of ${ocrResult.page_count})` : ''}
                    </div>
                    <div className="ocr-preview-box">
                      <img
                        src={ocrFilePreview}
                        alt="Uploaded attendance sheet preview"
                        className="ocr-preview-img"
                      />
                    </div>
                  </div>
                )}

                {ocrStatus === 'done' && ocrResult && (
                  <div style={{ marginTop: '12px' }}>
                    <div className="notice notice-info">
                      <div className="notice-title">
                        Extraction Complete ({ocrResult.page_count} page(s))
                      </div>
                      {ocrSummary && (
                        <span>
                          Found {ocrSummary.total_extracted} entries: {ocrSummary.valid} valid,{' '}
                          {ocrSummary.needs_review} needs review, {ocrSummary.invalid} unmatched,{' '}
                          {ocrSummary.duplicate} duplicate.
                        </span>
                      )}
                    </div>

                    {ocrResult.extraction_empty && (
                      <div className="notice notice-warn">
                        <div className="notice-title">No Entries Extracted</div>
                        No PRN entries were extracted from this file. Add entries manually below or
                        switch to Option A.
                      </div>
                    )}

                    {ocrResult.raw_text && (
                      <div style={{ marginBottom: '10px' }}>
                        <div className="label" style={{ marginBottom: '4px' }}>
                          Extracted Text
                        </div>
                        <div className="ocr-raw-box">{ocrResult.raw_text}</div>
                      </div>
                    )}

                    <div className="panel" style={{ marginTop: '10px' }}>
                      <div className="panel-header">
                        <h4 className="panel-title">OCR Verification Table</h4>
                        <div className="btn-row">
                          <input
                            type="text"
                            className="input-cell"
                            placeholder="PRN suffix..."
                            value={newManualPrn}
                            onChange={(e) => setNewManualPrn(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={handleAddOcrRow}
                          >
                            + Add
                          </button>
                        </div>
                      </div>
                      <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>PRN Suffix</th>
                              <th>OCR Result</th>
                              <th>Matched Student &amp; Full PRN</th>
                              <th>Validation</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ocrRows.map((row) => (
                              <tr
                                key={row.row_id}
                                className={row.validation === 'needs_review' ? 'row-mismatch' : ''}
                              >
                                <td>
                                  <input
                                    type="text"
                                    className="input-cell"
                                    value={row.roll_number}
                                    onChange={(e) => handleOcrRowChange(row.row_id, e.target.value)}
                                  />
                                </td>
                                <td className="mono">
                                  {row.ocr_result}
                                  {row.confidence != null && (
                                    <div className="label-hint">
                                      {Math.round(row.confidence * 100)}% conf.
                                    </div>
                                  )}
                                </td>
                                <td>
                                  {row.student_name ? (
                                    <div>
                                      <div>{row.student_name}</div>
                                      <div className="mono label-hint">{row.registration_no}</div>
                                    </div>
                                  ) : (
                                    <span className="muted">—</span>
                                  )}
                                  {row.reason && row.validation !== 'valid' && (
                                    <div className="label-hint">{row.reason}</div>
                                  )}
                                </td>
                                <td>
                                  <span className={`badge ${OCR_STATUS_BADGE[row.validation] || ''}`}>
                                    {OCR_STATUS_LABEL[row.validation] || row.validation}
                                  </span>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger"
                                    onClick={() => handleRemoveOcrRow(row.row_id)}
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                            {ocrRows.length === 0 && (
                              <tr>
                                <td colSpan={5} className="muted" style={{ textAlign: 'center', padding: '14px' }}>
                                  No extracted entries. Add PRN suffixes above or switch to Option A.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="confirm-box">
                      <label className="confirm-check">
                        <input
                          type="checkbox"
                          checked={ocrConfirmed}
                          onChange={(e) => setOcrConfirmed(e.target.checked)}
                        />
                        <span>
                          I have reviewed the extracted PRN values and confirm using this verified list
                          for attendance preparation.
                        </span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="divider" />

          <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || (inputMode === 'ocr' && (!ocrConfirmed || ocrStatus !== 'done'))}
            >
              {busy
                ? 'Preparing...'
                : inputMode === 'ocr'
                ? 'Use Verified PRNs & Prepare Attendance'
                : 'Prepare Attendance'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
