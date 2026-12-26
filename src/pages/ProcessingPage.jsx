import React, { useMemo, useState } from 'react';
import { api } from '../api';

export default function ProcessingPage({
  session,
  onSessionUpdated,
  onNavigate,
}) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [rawEdit, setRawEdit] = useState(session?.raw_roll_input || '');
  const [selectedByToken, setSelectedByToken] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  React.useEffect(() => {
    if (session) {
      setRawEdit(session.raw_roll_input || '');
      const initSel = {};
      (session.ambiguous_matches || []).forEach((item) => {
        initSel[item.token] = item.selected_student_ids || [];
      });
      setSelectedByToken(initSel);
    }
  }, [session?.id, session?.raw_roll_input, session?.ambiguous_matches]);

  const unresolvedAmbiguities = useMemo(
    () =>
      (session?.ambiguous_matches || []).filter(
        (a) => !(a.resolved && (a.selected_student_ids?.length || 0) > 0)
      ),
    [session]
  );

  const filteredEntries = useMemo(() => {
    if (!session?.entries) return [];
    const q = search.trim().toLowerCase();
    return session.entries.filter((entry) => {
      if (filter === 'present' && entry.prepared_status !== 'present') return false;
      if (filter === 'absent' && entry.prepared_status !== 'absent') return false;
      if (filter === 'locked' && !entry.is_locked) return false;
      if (q) {
        const prn = entry.prn || entry.registration_no || '';
        const hay = `${entry.serial_no} ${prn} ${entry.student_name || ''} ${entry.division || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [session, filter, search]);

  if (!session) {
    return (
      <div className="panel">
        <div className="panel-body">
          <h2 className="page-title" style={{ marginBottom: '6px' }}>No Prepared Attendance Yet</h2>
          <p className="page-subtitle">
            Go to the Attendance Workspace to select the student data source, enter PRN suffixes, and prepare attendance.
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

  const handleToggleStudent = async (entry) => {
    if (entry.is_locked) return;
    const nextStatus = entry.prepared_status === 'present' ? 'absent' : 'present';
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const updated = await api.updateSessionEntries(session.id, [
        { student_id: entry.student_id, prepared_status: nextStatus },
      ]);
      onSessionUpdated(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCandidate = (token, studentId) => {
    setSelectedByToken((prev) => {
      const current = prev[token] || [];
      const exists = current.includes(studentId);
      const next = exists
        ? current.filter((id) => id !== studentId)
        : [...current, studentId];
      return { ...prev, [token]: next };
    });
  };

  const handleResolveAmbiguity = async (token, studentIds) => {
    if (!studentIds || studentIds.length === 0) {
      setError('Select at least one student checkbox before clicking Mark Selected.');
      return;
    }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const updated = await api.resolveAmbiguity(session.id, token, studentIds);
      onSessionUpdated(updated);
      setInfo(
        `Resolved PRN suffix "${token}" (${studentIds.length} student(s) marked Present).`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReprocess = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const updated = await api.prepareAttendance({
        roster_id: session.roster_id,
        portal_url: session.portal_url,
        subject: session.subject,
        class_name: session.class_name,
        lecture_date: session.lecture_date,
        lecture_slot: session.lecture_slot,
        raw_roll_input: rawEdit,
        match_mode: 'prn_suffix',
      });
      onSessionUpdated(updated);
      setInfo('Reprocessed PRN suffixes into a refreshed prepared attendance session.');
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
          <h2 className="page-title">Attendance Processing &amp; PRN Validation</h2>
          <p className="page-subtitle">
            {session.subject} · {session.class_name} · {session.lecture_date}
            {session.lecture_slot ? ` (${session.lecture_slot})` : ''}
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => onNavigate('workspace')}>
            Back to Workspace
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => onNavigate('portal')}>
            Portal Connection
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={unresolvedAmbiguities.length > 0}
            title={
              unresolvedAmbiguities.length > 0
                ? 'Resolve all ambiguous PRN suffixes before proceeding'
                : 'Proceed to Review & Submission'
            }
            onClick={() => onNavigate('review')}
          >
            Review &amp; Submit
          </button>
        </div>
      </div>

      {error && (
        <div className="notice notice-danger">
          <div className="notice-title">Error</div>
          {error}
        </div>
      )}
      {info && (
        <div className="notice notice-success">
          <div className="notice-title">Updated</div>
          {info}
        </div>
      )}

      {/* Summary metrics */}
      <div className="summary-strip">
        <div className="metric-box">
          <div className="metric-label">Total Students</div>
          <div className="metric-value">{session.total_students}</div>
        </div>
        <div className="metric-box present">
          <div className="metric-label">Present Students</div>
          <div className="metric-value">{session.present_count}</div>
        </div>
        <div className="metric-box absent">
          <div className="metric-label">Absent Students</div>
          <div className="metric-value">{session.absent_count}</div>
        </div>
        <div className="metric-box warn">
          <div className="metric-label">Unresolved Ambiguous</div>
          <div className="metric-value">{unresolvedAmbiguities.length}</div>
        </div>
        <div className="metric-box warn">
          <div className="metric-label">Unmatched PRNs</div>
          <div className="metric-value">{session.invalid_rolls?.length || 0}</div>
        </div>
        <div className="metric-box warn">
          <div className="metric-label">Duplicate Inputs</div>
          <div className="metric-value">{session.duplicate_rolls?.length || 0}</div>
        </div>
        {session.locked_count > 0 && (
          <div className="metric-box">
            <div className="metric-label">Portal Locked</div>
            <div className="metric-value">{session.locked_count}</div>
          </div>
        )}
      </div>

      {/* Ambiguous PRN Suffix Resolution Panel */}
      {(session.ambiguous_matches?.length || 0) > 0 && (
        <div className="panel" style={{ marginBottom: '16px', borderColor: 'var(--warn-border)' }}>
          <div className="panel-header" style={{ backgroundColor: 'var(--warn-soft)' }}>
            <h3 className="panel-title" style={{ color: 'var(--warn)' }}>
              Ambiguous PRN Suffixes ({unresolvedAmbiguities.length} unresolved)
            </h3>
            <span className="label-hint">
              Multiple students share these ending digits — none are marked Present until explicitly selected
            </span>
          </div>
          <div className="panel-body">
            {session.ambiguous_matches.map((item) => {
              const chosen = selectedByToken[item.token] || [];
              const isResolved = Boolean(
                item.resolved && (item.selected_student_ids?.length || 0) > 0
              );
              return (
                <div
                  key={item.token}
                  className={`notice ${isResolved ? 'notice-success' : 'notice-warn'}`}
                  style={{ marginBottom: '10px' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div className="notice-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span>
                        Entered suffix <span className="mono">"{item.token}"</span> matched{' '}
                        {item.candidates.length} students
                      </span>
                      <span className={`badge ${isResolved ? 'badge-present' : 'badge-locked'}`}>
                        {isResolved ? 'Resolved' : 'Unresolved'}
                      </span>
                    </div>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={busy || chosen.length === 0}
                        onClick={() => handleResolveAmbiguity(item.token, chosen)}
                      >
                        Mark Selected ({chosen.length})
                      </button>
                    </div>
                  </div>

                  {!isResolved && item.is_single_digit && (
                    <div className="label-hint" style={{ marginTop: '4px' }}>
                      Tip: A 1-digit suffix produces many matches. You can edit the input below to a 2- or 3-digit suffix and reprocess, or select the intended student(s) here.
                    </div>
                  )}

                  <div style={{ marginTop: '8px', display: 'grid', gap: '6px' }}>
                    {item.candidates.map((cand) => (
                      <label
                        key={cand.student_id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: cand.is_locked ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          disabled={cand.is_locked || busy}
                          checked={chosen.includes(cand.student_id)}
                          onChange={() => handleToggleCandidate(item.token, cand.student_id)}
                        />
                        <span className="mono">{cand.prn}</span>
                        <span>— {cand.student_name}</span>
                        {cand.is_locked && (
                          <span className="badge badge-locked">
                            Locked ({cand.lock_reason || 'Portal lock'})
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Validation Findings */}
      {(session.invalid_rolls?.length > 0 ||
        session.duplicate_rolls?.length > 0 ||
        session.locked_matched_rolls?.length > 0) && (
        <div className="grid-equal" style={{ marginBottom: '16px' }}>
          {session.invalid_rolls?.length > 0 && (
            <div className="notice notice-danger" style={{ marginBottom: 0 }}>
              <div className="notice-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>Invalid PRN Suffixes ({session.invalid_rolls.length})</span>
                <span className="badge badge-absent">Invalid</span>
              </div>
              <div>No student matches the entered suffix:</div>
              <div className="token-list">
                {session.invalid_rolls.map((tok, i) => (
                  <span key={`${tok}-${i}`} className="token-chip">{tok}</span>
                ))}
              </div>
            </div>
          )}

          {session.duplicate_rolls?.length > 0 && (
            <div className="notice notice-warn" style={{ marginBottom: 0 }}>
              <div className="notice-title">
                Duplicate PRN Inputs Detected ({session.duplicate_rolls.length})
              </div>
              <div>Duplicate inputs were deduplicated automatically:</div>
              <div className="token-list">
                {session.duplicate_rolls.map((tok, i) => (
                  <span key={`${tok}-${i}`} className="token-chip">{tok}</span>
                ))}
              </div>
            </div>
          )}

          {session.locked_matched_rolls?.length > 0 && (
            <div className="notice notice-warn" style={{ marginBottom: 0 }}>
              <div className="notice-title">
                Matched Portal-Locked Students ({session.locked_matched_rolls.length})
              </div>
              <div>
                These PRN suffixes matched students who have a fee/account lock on the portal and cannot be ticked:
              </div>
              <div className="token-list">
                {session.locked_matched_rolls.map((tok, i) => (
                  <span key={`${tok}-${i}`} className="token-chip">{tok}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Re-edit PRN Suffixes */}
      <form onSubmit={handleReprocess} className="panel" style={{ marginBottom: '16px' }}>
        <div className="panel-header">
          <h3 className="panel-title">Edit PRN Suffix Input</h3>
          <span className="label-hint">Edit 2/3-digit PRN suffixes (leading zeros preserved) and reprocess</span>
        </div>
        <div className="panel-body">
          <div className="btn-row">
            <input
              id="reedit-prns"
              type="text"
              className="input mono"
              style={{ flex: 1 }}
              value={rawEdit}
              onChange={(e) => setRawEdit(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Reprocess PRNs
            </button>
          </div>
        </div>
      </form>

      {/* Complete Attendance Table */}
      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">Prepared Attendance Table ({filteredEntries.length})</h3>
          <div className="btn-row">
            <input
              type="search"
              className="input"
              style={{ width: '220px', padding: '4px 9px' }}
              placeholder="Search name or full PRN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {['all', 'present', 'absent', 'locked'].map((f) => (
              <button
                key={f}
                type="button"
                className={`btn btn-sm ${filter === f ? 'btn-primary' : ''}`}
                onClick={() => setFilter(f)}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Full PRN</th>
                <th>Student Name</th>
                <th>Division</th>
                <th>Matched Suffix</th>
                <th>Prepared Status</th>
                <th>Notes</th>
                <th>Correction</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((entry) => (
                <tr
                  key={entry.student_id}
                  className={entry.is_locked ? 'row-locked' : ''}
                >
                  <td className="mono">{entry.serial_no}</td>
                  <td className="mono">{entry.prn || entry.registration_no || <span className="muted">—</span>}</td>
                  <td>{entry.student_name}</td>
                  <td>{entry.division || <span className="muted">—</span>}</td>
                  <td className="mono">
                    {entry.matched_token || <span className="muted">—</span>}
                  </td>
                  <td>
                    {entry.is_locked ? (
                      <span className="badge badge-locked">Locked</span>
                    ) : entry.prepared_status === 'present' ? (
                      <span className="badge badge-present">Present</span>
                    ) : (
                      <span className="badge badge-absent">Absent</span>
                    )}
                  </td>
                  <td>
                    {entry.is_locked ? (
                      <span className="label-hint">{entry.lock_reason || 'Locked on portal'}</span>
                    ) : entry.manually_corrected ? (
                      <span className="badge badge-info">Manual correction</span>
                    ) : entry.matched_token ? (
                      <span className="label-hint">Matched 4-digit PRN suffix</span>
                    ) : (
                      <span className="muted">Default absent</span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy || entry.is_locked}
                      onClick={() => handleToggleStudent(entry)}
                    >
                      {entry.is_locked
                        ? 'Locked'
                        : entry.prepared_status === 'present'
                        ? 'Mark Absent'
                        : 'Mark Present'}
                    </button>
                  </td>
                </tr>
              ))}
              {filteredEntries.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: '18px' }}>
                    No students match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
