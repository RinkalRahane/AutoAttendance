import React, { useState } from 'react';
import { api } from '../api';

export default function PortalConnectionPage({
  workspace,
  setWorkspace,
  portalStatus,
  onPortalStatusUpdated,
  onRostersUpdated,
  onNavigate,
}) {
  const [urlInput, setUrlInput] = useState(
    workspace.portalUrl || 'https://ums.sanjivani.edu.in/'
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [inspection, setInspection] = useState(portalStatus?.last_inspection || null);

  const handleOpenBrowser = async (e) => {
    e.preventDefault();
    if (!urlInput.trim()) {
      setError('Enter the official portal URL first.');
      return;
    }
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const status = await api.openPortal(urlInput.trim());
      setWorkspace((prev) => ({ ...prev, portalUrl: urlInput.trim() }));
      onPortalStatusUpdated(status);
      setInfo(
        'Browser window opened. Please sign in directly inside the browser and navigate to the lecture attendance entry popup/page.'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleInspect = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api.inspectPortal();
      setInspection(res.inspection);
      onPortalStatusUpdated(res.status);
      if (res.inspection?.is_login_page) {
        setInfo('The active browser page appears to be a login page. Complete login in the browser, open the attendance entry page, and inspect again.');
      } else if (res.inspection?.supported_attendance_page) {
        setInfo('Attendance entry table and Save controls detected on the active portal page.');
      } else {
        setInfo('Page inspected. Navigate to the attendance entry popup/page if you are still on the dashboard.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncRoster = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await api.syncRosterFromPortal('');
      await onRostersUpdated(res.roster.id);
      if (res.portal_metadata) {
        setWorkspace((prev) => ({
          ...prev,
          subject: res.portal_metadata.subject || prev.subject,
          className: res.portal_metadata.class_name || prev.className,
          lectureDate: res.portal_metadata.lecture_date_iso || prev.lectureDate,
          lectureSlot: res.portal_metadata.time_slot || prev.lectureSlot,
        }));
      }
      setInfo(
        `Synced "${res.roster.label}" (${res.roster.student_count} students) into local storage.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseBrowser = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const status = await api.closePortal();
      onPortalStatusUpdated(status);
      setInspection(null);
      setInfo('Playwright browser session closed.');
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
          <h2 className="page-title">Official Portal Connection</h2>
          <p className="page-subtitle">
            Open the college attendance portal in a teacher-controlled Playwright browser session.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => onNavigate('workspace')}>
            Workspace
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('review')}>
            Review &amp; Submit
          </button>
        </div>
      </div>

      <div className="notice notice-info">
        <div className="notice-title">Authorized Teacher Session Policy</div>
        Sign in directly inside the Playwright browser window. This tool never collects, stores, or
        requests your password, and never bypasses login, CAPTCHA, MFA, or access restrictions.
      </div>

      {error && (
        <div className="notice notice-danger">
          <div className="notice-title">Portal Connection Notice</div>
          {error}
        </div>
      )}
      {info && (
        <div className="notice notice-success">
          <div className="notice-title">Status</div>
          {info}
        </div>
      )}

      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Browser Session Controls</h3>
            <span className={`badge ${portalStatus.browser_open ? 'badge-present' : ''}`}>
              {portalStatus.browser_open ? 'Browser Open' : 'Disconnected'}
            </span>
          </div>
          <div className="panel-body">
            <form onSubmit={handleOpenBrowser}>
              <div className="field" style={{ marginBottom: '12px' }}>
                <label className="label" htmlFor="conn-portal-url">
                  Official Portal URL
                </label>
                <input
                  id="conn-portal-url"
                  type="url"
                  className="input mono"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://ums.sanjivani.edu.in/"
                  required
                />
              </div>

              <div className="btn-row">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {portalStatus.browser_open ? 'Navigate Portal Browser' : 'Launch Browser & Open Portal'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || !portalStatus.browser_open}
                  onClick={handleInspect}
                >
                  Inspect Active Portal Page
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy || !portalStatus.browser_open}
                  onClick={handleCloseBrowser}
                >
                  Close Browser
                </button>
              </div>
            </form>

            <div className="divider" />

            <div className="kv-list">
              <span className="kv-key">Browser State</span>
              <span className="kv-val">
                {portalStatus.browser_open ? 'Running (visible Playwright window)' : 'Not running'}
              </span>
              <span className="kv-key">Current Page URL</span>
              <span className="kv-val mono">{portalStatus.current_url || '—'}</span>
              <span className="kv-key">Current Page Title</span>
              <span className="kv-val">{portalStatus.page_title || '—'}</span>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Live Portal Structure Inspection</h3>
          </div>
          <div className="panel-body">
            {!inspection ? (
              <p className="page-subtitle" style={{ marginTop: 0 }}>
                After logging in and opening the lecture attendance page in the browser, click{' '}
                <strong>Inspect Active Portal Page</strong> to verify detected controls before
                syncing or submitting.
              </p>
            ) : (
              <div>
                <div className="kv-list" style={{ marginBottom: '12px' }}>
                  <span className="kv-key">Page Classification</span>
                  <span className="kv-val">
                    {inspection.is_login_page ? (
                      <span className="badge badge-locked">Login Required</span>
                    ) : inspection.supported_attendance_page ? (
                      <span className="badge badge-present">Supported Attendance Entry Page</span>
                    ) : (
                      <span className="badge badge-absent">Attendance Controls Not Found</span>
                    )}
                  </span>
                  <span className="kv-key">Subject</span>
                  <span className="kv-val">{inspection.metadata?.subject || '—'}</span>
                  <span className="kv-key">Class / Division</span>
                  <span className="kv-val">{inspection.metadata?.class_name || '—'}</span>
                  <span className="kv-key">Date &amp; Slot</span>
                  <span className="kv-val">
                    {inspection.metadata?.lecture_date || '—'}{' '}
                    {inspection.metadata?.time_slot ? `(${inspection.metadata.time_slot})` : ''}
                  </span>
                  <span className="kv-key">Student Table Rows</span>
                  <span className="kv-val mono">
                    {inspection.student_count} total ({inspection.checkbox_count} checkboxes,{' '}
                    {inspection.locked_count} locked)
                  </span>
                  <span className="kv-key">Save Control</span>
                  <span className="kv-val mono">
                    {inspection.save_button_selector || 'Not detected'}
                  </span>
                </div>

                {inspection.warnings?.length > 0 && (
                  <div className="notice notice-warn">
                    <div className="notice-title">Inspection Warnings</div>
                    <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                      {inspection.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {inspection.supported_attendance_page && (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={handleSyncRoster}
                    >
                      Load Live Student List from Portal
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onNavigate('workspace')}
                    >
                      Enter PRN Suffixes in Workspace
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
