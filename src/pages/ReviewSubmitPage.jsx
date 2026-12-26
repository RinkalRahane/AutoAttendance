import React, { useEffect, useState } from 'react';
import { api } from '../api';

export default function ReviewSubmitPage({
  session,
  onSessionUpdated,
  portalStatus,
  onPortalStatusUpdated,
  onNavigate,
  onHistoryRefresh,
}) {
  const [comparison, setComparison] = useState(null);
  const [comparisonError, setComparisonError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resultNotice, setResultNotice] = useState(null);

  useEffect(() => {
    setComparison(null);
    setComparisonError('');
    setConfirmed(false);
    setError('');
    setResultNotice(null);
  }, [session?.id, session?.updated_at]);

  useEffect(() => {
    api
      .getPortalStatus()
      .then((st) => onPortalStatusUpdated(st))
      .catch(() => {});
  }, [onPortalStatusUpdated]);

  if (!session) {
    return (
      <div className="panel">
        <div className="panel-body">
          <h2 className="page-title" style={{ marginBottom: '6px' }}>No Attendance Prepared for Review</h2>
          <p className="page-subtitle">
            Prepare attendance from the Workspace first before comparing or submitting to the portal.
          </p>
          <div style={{ marginTop: '14px' }}>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('workspace')}>
              Go to Workspace
            </button>
          </div>
        </div>
      </div>
    );
  }

  const unresolvedAmbiguities = (session?.ambiguous_matches || []).filter(
    (a) => !(a.resolved && (a.selected_student_ids?.length || 0) > 0)
  );

  const comparisonReady = Boolean(comparison && comparison.supported && !comparisonError);
  const canInteractWithPortal =
    !busy &&
    confirmed &&
    portalStatus.browser_open &&
    comparisonReady &&
    unresolvedAmbiguities.length === 0;

  const handleCompare = async () => {
    setBusy(true);
    setError('');
    setComparisonError('');
    setResultNotice(null);
    setConfirmed(false);
    try {
      const res = await api.compareWithPortal(session.id);
      setComparison(res);
      if (!res?.supported) {
        setComparisonError(
          'The active portal page is not a supported attendance entry form. Submission remains disabled.'
        );
      }
      const st = await api.getPortalStatus().catch(() => null);
      if (st) onPortalStatusUpdated(st);
    } catch (err) {
      setComparison(null);
      setComparisonError(err.message);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyOnly = async () => {
    if (!comparisonReady) {
      setError('Run a successful Compare with Live Portal check first.');
      return;
    }
    if (!confirmed) {
      setError('Please tick the explicit teacher approval checkbox first.');
      return;
    }
    setBusy(true);
    setError('');
    setResultNotice(null);
    try {
      const res = await api.applyToPortalOnly(session.id);
      if (res.comparison) setComparison(res.comparison);
      if (res.session) onSessionUpdated(res.session);
      onHistoryRefresh();
      setResultNotice({
        type: 'info',
        title: 'Marks Applied in Portal Browser (Not Submitted Yet)',
        text: res.message,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!comparisonReady) {
      setError('Submission is blocked until Compare with Live Portal succeeds.');
      return;
    }
    if (!confirmed) {
      setError('Explicit teacher approval is required before submitting.');
      return;
    }
    setBusy(true);
    setError('');
    setResultNotice(null);
    try {
      const res = await api.submitToPortal(session.id, true);
      if (res.session) onSessionUpdated(res.session);
      if (res.status) onPortalStatusUpdated(res.status);
      onHistoryRefresh();

      if (res.submitted) {
        setResultNotice({
          type: 'success',
          title: 'Portal Confirmed Submission',
          text: res.message,
        });
      } else {
        setResultNotice({
          type: 'danger',
          title: 'Submission Not Confirmed by Portal',
          text: res.message,
        });
      }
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
          <h2 className="page-title">Review and Submission</h2>
          <p className="page-subtitle">
            Compare prepared PRN attendance against the live portal page before giving explicit approval.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => onNavigate('processing')}>
            Back to Processing
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleCompare}
            disabled={busy}
          >
            {busy ? 'Comparing...' : 'Compare with Live Portal'}
          </button>
        </div>
      </div>

      {!portalStatus.browser_open && (
        <div className="notice notice-warn">
          <div className="notice-title">Portal Browser Not Open</div>
          Open and authenticate in the official portal on{' '}
          <button
            type="button"
            className="btn btn-sm"
            style={{ marginLeft: '6px' }}
            onClick={() => onNavigate('portal')}
          >
            Page 3: Portal Connection
          </button>{' '}
          before comparing or submitting.
        </div>
      )}

      {unresolvedAmbiguities.length > 0 && (
        <div className="notice notice-danger">
          <div className="notice-title">Unresolved Ambiguous PRN Suffixes</div>
          Return to Page 2 (Processing) to resolve ambiguous suffix(es):{' '}
          <span className="mono">
            {unresolvedAmbiguities.map((a) => a.token).join(', ')}
          </span>
          . Submission is blocked until every ambiguity is resolved.
        </div>
      )}

      {(error || comparisonError) && (
        <div className="notice notice-danger">
          <div className="notice-title">Portal Comparison / Connection Error</div>
          {error || comparisonError}
        </div>
      )}

      {resultNotice && (
        <div className={`notice notice-${resultNotice.type}`}>
          <div className="notice-title">{resultNotice.title}</div>
          {resultNotice.text}
        </div>
      )}

      {/* Lecture & Metadata Verification */}
      <div className="grid-equal" style={{ marginBottom: '16px' }}>
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Prepared Session Details</h3>
            <span className="badge">{session.status}</span>
          </div>
          <div className="panel-body">
            <div className="kv-list">
              <span className="kv-key">Subject</span>
              <span className="kv-val">{session.subject}</span>
              <span className="kv-key">Class / Division</span>
              <span className="kv-val">{session.class_name}</span>
              <span className="kv-key">Lecture Date</span>
              <span className="kv-val mono">{session.lecture_date}</span>
              <span className="kv-key">Time Slot</span>
              <span className="kv-val">{session.lecture_slot || '—'}</span>
              <span className="kv-key">Prepared Counts</span>
              <span className="kv-val mono">
                Total {session.total_students} · Present {session.present_count} · Absent{' '}
                {session.absent_count}
              </span>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Live Portal Record</h3>
            <span className={`badge ${comparisonReady ? 'badge-present' : ''}`}>
              {comparisonReady ? 'Connected & Compared' : 'Comparison Required'}
            </span>
          </div>
          <div className="panel-body">
            {!comparison ? (
              <p className="page-subtitle" style={{ marginTop: 0 }}>
                Click <strong>Compare with Live Portal</strong> to verify the active portal
                page&apos;s subject, lecture, student PRNs, and current checkbox states. Submission
                remains disabled until comparison succeeds.
              </p>
            ) : (
              <div className="kv-list">
                <span className="kv-key">Portal Subject</span>
                <span className="kv-val">{comparison.portal_metadata?.subject || '—'}</span>
                <span className="kv-key">Portal Class</span>
                <span className="kv-val">{comparison.portal_metadata?.class_name || '—'}</span>
                <span className="kv-key">Portal Date / Slot</span>
                <span className="kv-val mono">
                  {comparison.portal_metadata?.lecture_date || '—'}{' '}
                  {comparison.portal_metadata?.time_slot
                    ? `· ${comparison.portal_metadata.time_slot}`
                    : ''}
                </span>
                <span className="kv-key">Portal Counts</span>
                <span className="kv-val mono">
                  Total {comparison.portal_counts?.total ?? 0} · Checked{' '}
                  {comparison.portal_counts?.present ?? 0} · Unchecked{' '}
                  {comparison.portal_counts?.absent ?? 0} · Locked{' '}
                  {comparison.portal_counts?.locked ?? 0}
                </span>
                <span className="kv-key">Required Fields</span>
                <span className="kv-val">
                  {comparison.required_fields_ok ? (
                    <span className="badge badge-present">Portal required fields filled</span>
                  ) : (
                    <span className="badge badge-locked">
                      Missing on portal: {(comparison.missing_required_fields || []).join(', ')}
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {comparison && (
        <>
          <div className="summary-strip">
            <div className="metric-box present">
              <div className="metric-label">Matching Portal</div>
              <div className="metric-value">{comparison.summary.matching}</div>
            </div>
            <div className="metric-box warn">
              <div className="metric-label">Mismatches</div>
              <div className="metric-value">{comparison.summary.mismatches}</div>
            </div>
            <div className="metric-box">
              <div className="metric-label">Locked on Portal</div>
              <div className="metric-value">{comparison.summary.locked}</div>
            </div>
            <div className="metric-box absent">
              <div className="metric-label">Not Found on Portal</div>
              <div className="metric-value">{comparison.summary.missing_on_portal}</div>
            </div>
          </div>

          {comparison.metadata_warnings?.length > 0 && (
            <div className="notice notice-warn">
              <div className="notice-title">Metadata Mismatch Warning</div>
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                {comparison.metadata_warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Explicit Confirmation Box */}
      <div className="confirm-box" style={{ marginBottom: '16px' }}>
        <label className="confirm-check">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={!comparisonReady}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            I have reviewed the subject, lecture date, complete PRNs, prepared vs. live portal
            status, and any highlighted mismatches, and I personally approve interacting with and
            submitting attendance to the official portal.
          </span>
        </label>

        {!comparisonReady && (
          <div className="label-hint" style={{ marginTop: '6px' }}>
            Run <strong>Compare with Live Portal</strong> successfully before approving submission.
          </div>
        )}

        <div className="btn-row" style={{ marginTop: '12px' }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!canInteractWithPortal}
            onClick={handleApplyOnly}
          >
            Apply Marks in Browser Only (Do Not Save)
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canInteractWithPortal}
            onClick={handleSubmit}
          >
            {busy ? 'Submitting...' : 'Confirm & Submit Attendance to Portal'}
          </button>
        </div>
      </div>

      {/* Comparison / Complete List Table */}
      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">
            Complete Attendance &amp; Comparison List (
            {comparison ? comparison.rows.length : session.entries.length})
          </h3>
          <span className="label-hint">Mismatched student records are highlighted</span>
        </div>
        <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Full PRN</th>
                <th>Student Name</th>
                <th>Matched Suffix</th>
                <th>Prepared Status</th>
                <th>Live Portal Status</th>
                <th>Comparison</th>
              </tr>
            </thead>
            <tbody>
              {(comparison ? comparison.rows : session.entries).map((row, idx) => {
                const isMismatch = comparison
                  ? row.comparison === 'mismatch' || row.comparison === 'missing_on_portal'
                  : false;
                return (
                  <tr
                    key={`${row.prn || row.registration_no || idx}`}
                    className={
                      row.is_locked ? 'row-locked' : isMismatch ? 'row-mismatch' : ''
                    }
                  >
                    <td className="mono">{row.serial_no || idx + 1}</td>
                    <td className="mono">{row.prn || row.registration_no || '—'}</td>
                    <td>{row.student_name}</td>
                    <td className="mono">{row.matched_token || <span className="muted">—</span>}</td>
                    <td>
                      {row.is_locked ? (
                        <span className="badge badge-locked">Locked</span>
                      ) : row.prepared_status === 'present' ? (
                        <span className="badge badge-present">Present</span>
                      ) : (
                        <span className="badge badge-absent">Absent</span>
                      )}
                    </td>
                    <td>
                      {comparison ? (
                        row.portal_status === 'locked' ? (
                          <span className="badge badge-locked">Locked</span>
                        ) : row.portal_status === 'present' ? (
                          <span className="badge badge-present">Present</span>
                        ) : row.portal_status === 'absent' ? (
                          <span className="badge badge-absent">Absent</span>
                        ) : (
                          <span className="badge badge-absent">Not Found</span>
                        )
                      ) : (
                        <span className="muted">Not fetched</span>
                      )}
                    </td>
                    <td>
                      {comparison ? (
                        row.comparison === 'match' ? (
                          <span className="badge badge-present">Matches</span>
                        ) : row.comparison === 'mismatch' ? (
                          <span className="badge badge-locked">Mismatch — Will Update</span>
                        ) : row.comparison === 'locked' ? (
                          <span className="badge badge-locked">Portal Locked</span>
                        ) : (
                          <span className="badge badge-absent">{row.comparison}</span>
                        )
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
