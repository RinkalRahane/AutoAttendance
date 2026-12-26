import React from 'react';

const STATUS_BADGE = {
  submitted: 'badge-present',
  applied: 'badge-info',
  prepared: 'badge',
  submission_failed: 'badge-absent',
  unsupported: 'badge-locked',
};

const STATUS_LABEL = {
  submitted: 'Submitted (Confirmed)',
  applied: 'Applied (Not Saved)',
  prepared: 'Prepared Locally',
  submission_failed: 'Submission Failed',
  unsupported: 'Unsupported Portal',
};

export default function HistoryPage({ history, onRefresh, onLoadSession }) {
  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">Attendance History</h2>
          <p className="page-subtitle">
            Local SQLite log of prepared attendance sessions and verified portal submissions.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={onRefresh}>
            Refresh History
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">Recorded Sessions ({history.length})</h3>
        </div>
        <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Subject</th>
                <th>Class</th>
                <th>Lecture / Slot</th>
                <th>Total</th>
                <th>Present</th>
                <th>Absent</th>
                <th>Status</th>
                <th>Portal Confirmation / Note</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr key={item.id}>
                  <td className="mono">{item.lecture_date}</td>
                  <td>{item.subject}</td>
                  <td>{item.class_name}</td>
                  <td>{item.lecture_slot || <span className="muted">—</span>}</td>
                  <td className="mono">{item.total_students}</td>
                  <td className="mono" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                    {item.present_count}
                  </td>
                  <td className="mono" style={{ color: 'var(--danger)', fontWeight: 600 }}>
                    {item.absent_count}
                  </td>
                  <td>
                    <span className={`badge ${STATUS_BADGE[item.status] || ''}`}>
                      {STATUS_LABEL[item.status] || item.status}
                    </span>
                  </td>
                  <td>
                    <span className="label-hint">
                      {item.portal_confirmation_text || '—'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onLoadSession(item.id)}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr>
                  <td colSpan={10} className="muted" style={{ textAlign: 'center', padding: '24px' }}>
                    No attendance records yet. Prepare attendance from the Workspace to begin.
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
