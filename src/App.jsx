import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import WorkspacePage from './pages/WorkspacePage';
import ProcessingPage from './pages/ProcessingPage';
import PortalConnectionPage from './pages/PortalConnectionPage';
import ReviewSubmitPage from './pages/ReviewSubmitPage';
import HistoryPage from './pages/HistoryPage';

const TABS = [
  { id: 'workspace', step: '01', label: 'Workspace' },
  { id: 'processing', step: '02', label: 'Processing' },
  { id: 'portal', step: '03', label: 'Portal Connection' },
  { id: 'review', step: '04', label: 'Review & Submit' },
  { id: 'history', step: '05', label: 'History' },
];

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState('workspace');
  const [workspace, setWorkspace] = useState({
    portalUrl: 'https://ums.sanjivani.edu.in/',
    subject: '',
    className: '',
    lectureDate: todayISO(),
    lectureSlot: '',
    rollInput: '',
    matchMode: 'prn_suffix',
  });

  const [rosters, setRosters] = useState([]);
  const [selectedRosterId, setSelectedRosterId] = useState(null);
  const [selectedRosterDetail, setSelectedRosterDetail] = useState(null);
  const [currentSession, setCurrentSession] = useState(null);
  const [history, setHistory] = useState([]);
  const [portalStatus, setPortalStatus] = useState({
    browser_open: false,
    current_url: '',
    page_title: '',
    last_inspection: null,
  });
  const [backendError, setBackendError] = useState('');

  const refreshRosters = useCallback(async (selectId = null) => {
    const data = await api.listRosters();
    setRosters(data);
    const chosenId = selectId || (!selectedRosterId && data.length > 0 ? data[0].id : null);
    if (chosenId) {
      setSelectedRosterId(chosenId);
      const chosen = data.find((r) => r.id === chosenId);
      if (chosen) {
        setWorkspace((prev) => ({
          ...prev,
          subject: prev.subject || chosen.subject || '',
          className: prev.className || chosen.class_name || '',
          lectureDate: chosen.detected_date || prev.lectureDate,
          lectureSlot: prev.lectureSlot || chosen.detected_slot || '',
          matchMode: 'prn_suffix',
        }));
      }
    }
  }, [selectedRosterId]);

  const refreshHistory = useCallback(async () => {
    const data = await api.listHistory();
    setHistory(data);
  }, []);

  const refreshPortalStatus = useCallback(async () => {
    const st = await api.getPortalStatus();
    setPortalStatus(st);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await api.getHealth();
        await Promise.all([refreshRosters(), refreshHistory(), refreshPortalStatus()]);
        setBackendError('');
      } catch (err) {
        setBackendError(`Backend API unreachable: ${err.message}`);
      }
    })();
  }, []);

  useEffect(() => {
    if (!selectedRosterId) {
      setSelectedRosterDetail(null);
      return;
    }
    api.getRoster(selectedRosterId).then(setSelectedRosterDetail).catch(() => {});
  }, [selectedRosterId]);

  const handlePrepared = (session) => {
    setCurrentSession(session);
    refreshHistory();
    setActiveTab('processing');
  };

  const handleLoadSession = async (sessionId) => {
    const session = await api.getSession(sessionId);
    setCurrentSession(session);
    setSelectedRosterId(session.roster_id);
    setWorkspace((prev) => ({
      ...prev,
      portalUrl: session.portal_url || prev.portalUrl,
      subject: session.subject,
      className: session.class_name,
      lectureDate: session.lecture_date,
      lectureSlot: session.lecture_slot || '',
      rollInput: session.raw_roll_input || '',
      matchMode: session.match_mode || 'auto',
    }));
    setActiveTab('processing');
  };

  const statusClass = portalStatus.last_inspection?.supported_attendance_page
    ? 'connected'
    : portalStatus.browser_open
    ? 'browser-open'
    : '';

  const statusText = portalStatus.last_inspection?.supported_attendance_page
    ? 'Portal Attendance Ready'
    : portalStatus.browser_open
    ? 'Browser Open'
    : 'Local Mode';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1 className="brand-title">Attendance Entry Assistant</h1>
            <span className="brand-tag">Faculty PRN-Based Attendance Preparation</span>
          </div>

          <nav className="nav-tabs" aria-label="Primary">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`nav-tab ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="nav-step">{tab.step}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>

          <div className={`status-pill ${statusClass}`}>
            <span className="status-dot" />
            <span>{statusText}</span>
          </div>
        </div>
      </header>

      <main className="main-container">
        {backendError && (
          <div className="notice notice-danger">
            <div className="notice-title">Backend Connection Error</div>
            {backendError}
          </div>
        )}

        {activeTab === 'workspace' && (
          <WorkspacePage
            workspace={workspace}
            setWorkspace={setWorkspace}
            rosters={rosters}
            selectedRosterId={selectedRosterId}
            onPrepared={handlePrepared}
            portalStatus={portalStatus}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'processing' && (
          <ProcessingPage
            session={currentSession}
            onSessionUpdated={(s) => {
              setCurrentSession(s);
              refreshHistory();
            }}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'portal' && (
          <PortalConnectionPage
            workspace={workspace}
            setWorkspace={setWorkspace}
            portalStatus={portalStatus}
            onPortalStatusUpdated={setPortalStatus}
            onRostersUpdated={refreshRosters}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'review' && (
          <ReviewSubmitPage
            session={currentSession}
            onSessionUpdated={(s) => {
              setCurrentSession(s);
              refreshHistory();
            }}
            portalStatus={portalStatus}
            onPortalStatusUpdated={setPortalStatus}
            onNavigate={setActiveTab}
            onHistoryRefresh={refreshHistory}
          />
        )}

        {activeTab === 'history' && (
          <HistoryPage
            history={history}
            onRefresh={refreshHistory}
            onLoadSession={handleLoadSession}
          />
        )}
      </main>
    </div>
  );
}
