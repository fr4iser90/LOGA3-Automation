/**
 * googleDaily.js — UI for the daily Google automation (P1-4).
 *
 * Connects the headless daily job to Google via a "Desktop app" OAuth client:
 * the GUI server stores the refresh token locally (data/google-oauth.json),
 * so end users never need a service account. Everything here is optional —
 * if the daily-sync block is not on the page, init does nothing.
 *
 * Server side lives in src/loga3-google-oauth.js + the /api/google/daily/…
 * routes in src/loga3-gui-server.js. The interactive one-off sync (GIS,
 * in-memory token) stays in google.js — different backend, different token.
 */

/** Poll while the user finishes the Google login in the browser (~90 s). */
const POLL_INTERVAL_MS = 2000;
const POLL_MAX_TRIES = 45;

let pollTimer = null;

function ti(key, vars = {}) {
    if (typeof window.t === 'function') return window.t(key, vars);
    return key;
}

function escapeHtml(str) {
    if (str == null) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

async function api(path, options) {
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || data.message || ti('errRequest'));
    return data;
}

export function initDailyGoogleAutomation() {
    const statusEl = document.getElementById('dailyGoogleStatus');
    const connectBtn = document.getElementById('dailyGoogleConnectBtn');
    const disconnectBtn = document.getElementById('dailyGoogleDisconnectBtn');
    const calendarWrap = document.getElementById('dailyGoogleCalendarWrap');
    const calendarSelect = document.getElementById('dailyGoogleCalendarSelect');
    const clientWrap = document.getElementById('dailyGoogleClientWrap');
    const clientIdInput = document.getElementById('dailyGoogleClientIdInput');
    const msgEl = document.getElementById('dailyGoogleMsg');

    if (!statusEl || !connectBtn) return; // daily block not on this page

    function setMsg(text, { error = false } = {}) {
        if (!msgEl) return;
        if (!text) {
            msgEl.hidden = true;
            return;
        }
        msgEl.textContent = text;
        msgEl.hidden = false;
        msgEl.style.color = error ? 'var(--missing)' : '';
    }

    async function loadCalendars(preferId) {
        const data = await api('/api/google/daily/calendars');
        if (!data.ok) throw new Error(data.message || 'Fehler');
        calendarSelect.innerHTML = (data.items || []).map((cal) => {
            const label = cal.primary ? `${cal.summary} (Hauptkalender)` : cal.summary;
            return `<option value="${escapeHtml(cal.id)}">${escapeHtml(label)}</option>`;
        }).join('');
        if (preferId && (data.items || []).some((c) => c.id === preferId)) {
            calendarSelect.value = preferId;
        } else {
            const preferred = (data.items || []).find((c) => /dienstplan|schicht|loga/i.test(c.summary || ''))
                || (data.items || []).find((c) => !c.primary)
                || (data.items || [])[0];
            if (preferred) calendarSelect.value = preferred.id;
        }
        calendarWrap.hidden = false;
    }

    async function refreshStatus() {
        const data = await api('/api/google/daily/status');
        clientWrap.hidden = data.clientIdConfigured;
        if (data.connected) {
            connectBtn.hidden = true;
            disconnectBtn.hidden = false;
            statusEl.textContent = data.calendarConfigured
                ? ti('dailyGoogleStatusOn')
                : ti('dailyGoogleStatusOnNoCalendar');
            try {
                await loadCalendars(data.calendarId);
            } catch {
                // status line stays; calendars can be loaded after (re)connecting
            }
        } else {
            connectBtn.hidden = false;
            disconnectBtn.hidden = true;
            calendarWrap.hidden = true;
            statusEl.textContent = ti('dailyGoogleStatusOff');
        }
    }

    connectBtn.addEventListener('click', async () => {
        connectBtn.disabled = true;
        setMsg(ti('dailyGoogleConnecting'));
        try {
            const data = await api('/api/google/daily/connect', { method: 'POST' });
            if (!data.ok) {
                setMsg(data.message || '', { error: true });
                if (data.needsClientId) clientWrap.hidden = false;
                return;
            }
            if (!data.opened && data.authUrl) {
                window.open(data.authUrl, '_blank', 'noopener');
            }
            let tries = 0;
            pollTimer = setInterval(async () => {
                tries++;
                try {
                    const status = await api('/api/google/daily/status');
                    if (status.connected) {
                        clearInterval(pollTimer);
                        pollTimer = null;
                        setMsg('');
                        await refreshStatus();
                        return;
                    }
                } catch { /* transient */ }
                if (tries >= POLL_MAX_TRIES) {
                    clearInterval(pollTimer);
                    pollTimer = null;
                    setMsg(ti('dailyGoogleTimeout'), { error: true });
                }
            }, POLL_INTERVAL_MS);
        } catch (error) {
            setMsg(error.message, { error: true });
        } finally {
            connectBtn.disabled = false;
        }
    });

    calendarSelect?.addEventListener('change', async () => {
        const calendarId = calendarSelect.value;
        if (!calendarId) return;
        try {
            await api('/api/google/daily/calendar', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ calendarId }),
            });
            setMsg(ti('dailyGoogleCalendarSaved'));
            statusEl.textContent = ti('dailyGoogleStatusOn');
        } catch (error) {
            setMsg(error.message, { error: true });
        }
    });

    disconnectBtn?.addEventListener('click', async () => {
        if (!confirm(ti('dailyGoogleDisconnectConfirm'))) return;
        try {
            await api('/api/google/daily', { method: 'DELETE' });
            setMsg('');
            await refreshStatus();
        } catch (error) {
            setMsg(error.message, { error: true });
        }
    });

    clientIdInput?.addEventListener('change', async () => {
        try {
            await api('/api/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ googleDesktopClientId: clientIdInput.value.trim() }),
            });
            setMsg(ti('dailyGoogleClientIdSaved'));
            await refreshStatus();
        } catch (error) {
            setMsg(error.message, { error: true });
        }
    });

    // Non-blocking: Google-Status ist optional — App bleibt voll funktionsfähig ohne
    refreshStatus().catch(() => {});
}