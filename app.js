const STORAGE_CONFIG_KEY = 'uuid_auth_jsonbin_config';
const STORAGE_DEMO_USERS_KEY = 'uuid_auth_demo_users';
const DEFAULT_CONFIG = {
  binId: '6b1c21359ae09061bba805e0',
  masterKey: '$2a$10$NzZDOnGazQP9wYS/8Ir07.FGDy4/ziGHvG1LdNaUmLxqXfIurbdKe',
  accessKey: '$2a$10$pJpTkGoKuFvyo7LHGxEaMu9.151JntKiRM49tvEZs2a8Fkx54qfqm'
};

const PERMANENT_SECRET_KEY = 'sk_live_62849e28ab8b408cbb4e4725';
let config = loadConfig();
let users = [];
let secretKey = PERMANENT_SECRET_KEY;
let currentFilter = 'all';
let editingUserUuid = null;
let currentSnippetLang = 'csharp';
let lastSyncAt = 0;

// DOM Elements
const userTableBody = document.getElementById('userTableBody');
const emptyState = document.getElementById('emptyState');
const searchInput = document.getElementById('searchInput');
const connectionDot = document.getElementById('connectionDot');
const connectionText = document.getElementById('connectionText');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  initParticles();
  initAntiDebug();
  initAuthGate();
  setDefaultExpiry(168); // 7 days default
  bindEvents();
  updateConnectionUI();
  if (sessionStorage.getItem('uuid_auth_logged_in') === '1') {
    loadUsers();
  }
  setInterval(render, 30000); // Live countdown refresh

  // Multi-device sync: refresh whenever the tab regains focus/visibility.
  const backgroundSync = () => {
    if (document.hidden || !isJsonBinConfigured()) return;
    if (Date.now() - lastSyncAt < 10000) return;
    loadUsers({ silent: true });
  };
  window.addEventListener('focus', backgroundSync);
  document.addEventListener('visibilitychange', backgroundSync);
});

function initAuthGate() {
  const loginOverlay = document.getElementById('loginOverlay');
  const appContainer = document.getElementById('appContainer');
  const loginForm = document.getElementById('loginForm');
  const loginError = document.getElementById('loginError');

  const unlock = () => {
    loginOverlay.style.display = 'none';
    appContainer.style.display = 'block';
  };

  if (sessionStorage.getItem('uuid_auth_logged_in') === '1') {
    unlock();
  }

  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('loginUser').value.trim();
    const p = document.getElementById('loginPass').value;
    if (u === 'blood' && p === 'vex') {
      sessionStorage.setItem('uuid_auth_logged_in', '1');
      loginError.style.display = 'none';
      unlock();
      loadUsers();
    } else {
      loginError.style.display = 'block';
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    sessionStorage.removeItem('uuid_auth_logged_in');
    appContainer.style.display = 'none';
    loginOverlay.style.display = 'grid';
    loginForm.reset();
  });
}

function initAntiDebug() {
  // Best-effort key blocking only. The old outer/inner window-size "devtools
  // detected" heuristic caused false positives (DPI scaling, snapped windows,
  // embedded browsers) that locked the whole panel behind an overlay, so it
  // was removed.
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    if (
      e.key === 'F12' ||
      (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase())) ||
      (e.ctrlKey && e.key.toUpperCase() === 'U')
    ) {
      e.preventDefault();
    }
  });
}

function initParticles() {
  const container = document.getElementById('bgParticles');
  if (!container) return;
  for (let i = 0; i < 22; i++) {
    const p = document.createElement('span');
    p.className = 'particle';
    p.style.left = `${Math.random() * 100}%`;
    p.style.animationDuration = `${8 + Math.random() * 14}s`;
    p.style.animationDelay = `${Math.random() * 10}s`;
    const size = 2 + Math.random() * 3;
    p.style.width = `${size}px`;
    p.style.height = `${size}px`;
    container.appendChild(p);
  }
}

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_CONFIG_KEY));
    if (saved && typeof saved === 'object' && 'binId' in saved) {
      return { binId: saved.binId || '', masterKey: saved.masterKey || '', accessKey: saved.accessKey || '' };
    }
    return { ...DEFAULT_CONFIG };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function isJsonBinConfigured() {
  return Boolean(config.binId && (config.masterKey || config.accessKey));
}

function canWrite() {
  return Boolean(config.binId && config.masterKey);
}

function updateConnectionUI() {
  if (isJsonBinConfigured()) {
    connectionDot.classList.add('connected');
    const mode = config.masterKey ? 'read/write' : 'read-only';
    connectionText.textContent = `JSONBin: ${config.binId.slice(0, 8)}... (${mode})`;
  } else {
    connectionDot.classList.remove('connected');
    connectionText.textContent = 'Local Demo Mode';
  }
}

// Toast Notifications
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast';
  const colors = { success: '#10b981', error: '#ef4444', info: '#818cf8' };
  toast.style.borderLeft = `3px solid ${colors[type] || colors.info}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    toast.style.transition = 'all 0.25s ease';
    setTimeout(() => toast.remove(), 250);
  }, 3000);
}

function isNetworkError(err) {
  return Boolean(err && (err.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(err.message || '')));
}

function syncFailureMessage(err) {
  if (window.location.protocol === 'file:') {
    return 'JSONBin cannot be reached from a file:// page. Close this tab, run start.bat in this folder, and open http://localhost:8080';
  }
  if (isNetworkError(err)) {
    return 'Cannot reach api.jsonbin.io — check your internet connection (a VPN, firewall or extension may be blocking it)';
  }
  return `JSONBin sync failed: ${err.message}`;
}

function showSyncBanner(message) {
  let bar = document.getElementById('syncBanner');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'syncBanner';
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9998;display:flex;align-items:center;justify-content:center;gap:12px;padding:10px 16px;background:rgba(127,29,29,0.96);color:#fff;font:600 13px/1.4 Inter,system-ui,sans-serif;';
    document.body.appendChild(bar);
  }
  bar.innerHTML = '';
  const text = document.createElement('span');
  text.textContent = message;
  const btn = document.createElement('button');
  btn.textContent = 'Retry';
  btn.style.cssText = 'background:#fff;color:#7f1d1d;border:0;border-radius:6px;padding:4px 12px;font:600 12px Inter,system-ui,sans-serif;cursor:pointer;';
  btn.addEventListener('click', () => {
    hideSyncBanner();
    loadUsers();
  });
  bar.appendChild(text);
  bar.appendChild(btn);
}

function hideSyncBanner() {
  const bar = document.getElementById('syncBanner');
  if (bar) bar.remove();
}

function normalizeRecord(record) {
  const rec = record && typeof record === 'object' ? record : {};
  const list = Array.isArray(rec.users) ? rec.users : [];
  return {
    secretKey: typeof rec.secretKey === 'string' && rec.secretKey ? rec.secretKey : null,
    users: list.filter((u) => u && typeof u.uuid === 'string' && typeof u.name === 'string')
  };
}

async function readErrorBody(res) {
  try {
    const text = await res.text();
    try {
      const parsed = JSON.parse(text);
      return parsed.message || text;
    } catch {
      return text;
    }
  } catch {
    return '';
  }
}

// Read the latest record. Calls JSONBin directly first (it sends permissive CORS
// headers), then falls back to the /api/jsonbin worker proxy when hosted on
// workers.dev. Also tries master key first, then access key for read-only devices.
async function fetchLatestRecord() {
  const creds = [];
  if (config.masterKey) creds.push({ 'X-Master-Key': config.masterKey });
  if (config.accessKey) creds.push({ 'X-Access-Key': config.accessKey });
  if (!creds.length) throw new Error('No JSONBin key configured');

  const urls = [`https://api.jsonbin.io/v3/b/${config.binId}/latest`];
  if (window.location.hostname.endsWith('workers.dev')) {
    urls.push(`/api/jsonbin?binId=${encodeURIComponent(config.binId)}`);
  }

  let lastErr = null;
  for (const url of urls) {
    for (const headers of creds) {
      let res;
      try {
        res = await fetch(url, { method: 'GET', cache: 'no-store', headers });
      } catch (err) {
        lastErr = err;
        break; // network failure on this URL -> try next URL
      }
      if (res.ok) {
        const data = await res.json();
        return normalizeRecord(data.record);
      }
      const detail = await readErrorBody(res);
      lastErr = new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
    }
  }
  throw lastErr || new Error('JSONBin read failed');
}

async function writeRecord(record) {
  if (!config.masterKey) throw new Error('Master key required (read-only mode)');

  const urls = [`https://api.jsonbin.io/v3/b/${config.binId}`];
  if (window.location.hostname.endsWith('workers.dev')) {
    urls.push(`/api/jsonbin?binId=${encodeURIComponent(config.binId)}`);
  }

  let lastErr = null;
  for (const url of urls) {
    let res;
    try {
      res = await fetch(url, {
        method: 'PUT',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Master-Key': config.masterKey
        },
        body: JSON.stringify(record)
      });
    } catch (err) {
      lastErr = err;
      continue; // network failure on this URL -> try next URL
    }
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.record ? normalizeRecord(data.record) : record;
    }
    const detail = await readErrorBody(res);
    lastErr = new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  throw lastErr || new Error('JSONBin write failed');
}

function loadDemoUsers() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_DEMO_USERS_KEY)) || [];
  } catch {
    return [];
  }
}

async function loadUsers({ silent = false } = {}) {
  if (!isJsonBinConfigured()) {
    users = loadDemoUsers();
    render();
    updateConnectionUI();
    return true;
  }

  try {
    const record = await fetchLatestRecord();
    users = record.users;
    if (record.secretKey) secretKey = record.secretKey;
    lastSyncAt = Date.now();
    hideSyncBanner();
    render();
    updateConnectionUI();
    if (!silent) showToast('Synced with JSONBin', 'success');
    return true;
  } catch (err) {
    if (isNetworkError(err) || window.location.protocol === 'file:') {
      showSyncBanner(syncFailureMessage(err));
    } else if (!silent) {
      showToast(`JSONBin sync failed: ${err.message}`, 'error');
    }
    return false;
  }
}

// Apply a change against the freshest server copy, then write it back.
// This prevents one device from overwriting another device's edits.
// The mutator receives the latest record; return `false` to skip the write.
async function mutateRecord(mutator) {
  if (!isJsonBinConfigured()) {
    const record = { secretKey, users: loadDemoUsers() };
    const out = await mutator(record);
    if (out !== false) {
      localStorage.setItem(STORAGE_DEMO_USERS_KEY, JSON.stringify(record.users));
      users = record.users;
      if (record.secretKey) secretKey = record.secretKey;
      render();
    }
    return true;
  }

  if (!canWrite()) {
    showToast('Read-only mode: master key required to make changes', 'error');
    return false;
  }

  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const record = await fetchLatestRecord();
      const out = await mutator(record);
      if (out === false) return true;
      const saved = await writeRecord(record);
      users = saved.users;
      if (saved.secretKey) secretKey = saved.secretKey;
      lastSyncAt = Date.now();
      hideSyncBanner();
      render();
      return true;
    } catch (err) {
      lastErr = err;
      if (/Master key required/.test(err.message) || /\bHTTP 40[13]\b/.test(err.message)) break;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (lastErr && (isNetworkError(lastErr) || window.location.protocol === 'file:')) {
    showSyncBanner(syncFailureMessage(lastErr));
  } else {
    showToast(`Sync failed: ${lastErr ? lastErr.message : 'unknown error'}`, 'error');
  }
  return false;
}

// Helpers
function generateSecretKey() {
  return 'sk_live_' + generateUUID().replace(/-/g, '').slice(0, 24);
}

function generateUUID() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function toLocalDatetimeValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function setDefaultExpiry(hours) {
  const input = document.getElementById('userExpiry');
  if (hours === 'lifetime') {
    input.value = '';
    input.disabled = true;
    input.required = false;
  } else {
    input.disabled = false;
    input.required = true;
    const target = new Date(Date.now() + Number(hours) * 3600 * 1000);
    input.value = toLocalDatetimeValue(target);
  }
}

function getUserStatus(user) {
  if (user.banned) return 'banned';
  if (user.expiresAt && new Date(user.expiresAt).getTime() <= Date.now()) return 'expired';
  return 'active';
}

function formatRemaining(expiresAt) {
  if (!expiresAt) return 'Lifetime';
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return 'Expired';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

// Render Stats & Table
function render() {
  const counts = { total: users.length, active: 0, banned: 0, expired: 0 };
  users.forEach((u) => counts[getUserStatus(u)]++);

  document.getElementById('statTotal').textContent = counts.total;
  document.getElementById('statActive').textContent = counts.active;
  document.getElementById('statBanned').textContent = counts.banned;
  document.getElementById('statExpired').textContent = counts.expired;

  const query = searchInput.value.trim().toLowerCase();
  const filtered = users.filter((u) => {
    const status = getUserStatus(u);
    const matchesFilter = currentFilter === 'all' || status === currentFilter;
    const matchesQuery =
      !query ||
      u.name.toLowerCase().includes(query) ||
      u.uuid.toLowerCase().includes(query);
    return matchesFilter && matchesQuery;
  });

  userTableBody.innerHTML = '';
  emptyState.style.display = filtered.length ? 'none' : 'block';

  filtered.forEach((u, idx) => {
    const status = getUserStatus(u);
    const tr = document.createElement('tr');
    tr.dataset.uuid = u.uuid;
    tr.style.animationDelay = `${Math.min(idx * 0.04, 0.3)}s`;

    const expiryText = u.expiresAt
      ? `${new Date(u.expiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}<br><span style="font-size:0.75rem;color:var(--text-muted)">${formatRemaining(u.expiresAt)}</span>`
      : '<span style="color:#34d399;font-weight:500;">Lifetime</span>';

    tr.innerHTML = `
      <td><strong>${escapeHtml(u.name)}</strong></td>
      <td>
        <span class="uuid-chip mono" title="Click to copy UUID" onclick="copyText('${u.uuid}')">
          ${u.uuid.slice(0, 13)}...
        </span>
      </td>
      <td><span class="badge badge-${status}">${status.toUpperCase()}</span></td>
      <td>${expiryText}</td>
      <td>
        <div class="actions-cell">
          <button class="btn btn-secondary btn-sm" onclick="toggleBan('${u.uuid}')">${u.banned ? 'Unban' : 'Ban'}</button>
          <button class="btn btn-secondary btn-sm" onclick="openEditExpiry('${u.uuid}')">Expiry</button>
          <button class="btn btn-danger btn-sm" onclick="deleteUser('${u.uuid}')">Delete</button>
        </div>
      </td>
    `;
    userTableBody.appendChild(tr);
  });
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

window.copyText = (text) => {
  navigator.clipboard.writeText(text);
  showToast('Copied to clipboard', 'info');
};

window.toggleBan = async (uuid) => {
  let changed = null;
  const ok = await mutateRecord((record) => {
    const user = record.users.find((u) => u.uuid === uuid);
    if (!user) return false;
    user.banned = !user.banned;
    changed = { name: user.name, banned: user.banned };
  });
  if (!ok) return;
  if (!changed) {
    showToast('User was already removed on another device', 'info');
    return;
  }
  showToast(`${changed.name} ${changed.banned ? 'banned' : 'unbanned'}`, changed.banned ? 'error' : 'success');
};

window.deleteUser = async (uuid) => {
  const row = userTableBody.querySelector(`tr[data-uuid="${CSS.escape(uuid)}"]`);
  if (row) {
    row.classList.add('row-removing');
    await new Promise((r) => setTimeout(r, 260));
  }

  let removed = null;
  const ok = await mutateRecord((record) => {
    const user = record.users.find((u) => u.uuid === uuid);
    if (!user) return false;
    removed = user.name;
    record.users = record.users.filter((u) => u.uuid !== uuid);
  });
  if (ok && removed) showToast(`Deleted ${removed}`, 'info');
  else if (ok && !removed) showToast('User already deleted on another device', 'info');
};

window.openEditExpiry = (uuid) => {
  const user = users.find((u) => u.uuid === uuid);
  if (!user) return;
  editingUserUuid = uuid;
  document.getElementById('expiryModalUser').textContent = `Updating expiry for ${user.name} (${user.uuid})`;
  const input = document.getElementById('editExpiryInput');
  input.value = user.expiresAt ? toLocalDatetimeValue(new Date(user.expiresAt)) : toLocalDatetimeValue(new Date(Date.now() + 7 * 86400000));
  openModal('expiryModal');
};

// Modals
function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

// Event Bindings
function bindEvents() {
  document.getElementById('genUuidBtn').addEventListener('click', () => {
    document.getElementById('userUuid').value = generateUUID();
  });

  document.querySelectorAll('#createPresets .preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#createPresets .preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      setDefaultExpiry(btn.dataset.hours);
    });
  });

  document.getElementById('createUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('userName').value.trim();
    const uuid = document.getElementById('userUuid').value.trim();
    const expiryInput = document.getElementById('userExpiry');
    const expiresAt = expiryInput.disabled || !expiryInput.value ? null : new Date(expiryInput.value).toISOString();

    let duplicate = false;
    const ok = await mutateRecord((record) => {
      if (record.users.some((u) => String(u.uuid).toLowerCase() === uuid.toLowerCase())) {
        duplicate = true;
        return false;
      }
      record.users.unshift({
        name,
        uuid,
        banned: false,
        expiresAt,
        createdAt: new Date().toISOString()
      });
    });

    if (!ok) return;
    if (duplicate) {
      showToast('A user with this UUID already exists', 'error');
      return;
    }

    e.target.reset();
    document.querySelectorAll('#createPresets .preset-btn').forEach((b) => b.classList.remove('active'));
    document.querySelector('#createPresets .preset-btn[data-hours="168"]').classList.add('active');
    setDefaultExpiry(168);
    showToast(`Created ${name}`, 'success');
  });

  searchInput.addEventListener('input', render);

  document.querySelectorAll('#filterTabs .filter-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#filterTabs .filter-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      currentFilter = tab.dataset.filter;
      render();
    });
  });

  document.getElementById('syncNowBtn').addEventListener('click', () => loadUsers());

  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ users }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `uuid-auth-users-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported users JSON', 'success');
  });

  // Settings Modal
  document.getElementById('openSettingsBtn').addEventListener('click', () => {
    document.getElementById('binIdInput').value = config.binId;
    document.getElementById('masterKeyInput').value = config.masterKey;
    document.getElementById('accessKeyInput').value = config.accessKey || '';
    openModal('settingsModal');
  });

  document.getElementById('saveConfigBtn').addEventListener('click', () => {
    config = {
      binId: document.getElementById('binIdInput').value.trim(),
      masterKey: document.getElementById('masterKeyInput').value.trim(),
      accessKey: document.getElementById('accessKeyInput').value.trim()
    };
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    updateConnectionUI();
    closeModal('settingsModal');
    loadUsers();
    if (isJsonBinConfigured() && !canWrite()) {
      showToast('Connected read-only (access key). Add a master key to edit.', 'info');
    }
  });

  document.getElementById('clearConfigBtn').addEventListener('click', () => {
    config = { binId: '', masterKey: '', accessKey: '' };
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    updateConnectionUI();
    closeModal('settingsModal');
    loadUsers();
    showToast('Switched to Local Demo Mode', 'info');
  });

  // Edit Expiry Modal
  document.querySelectorAll('#editPresets .preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById('editExpiryInput');
      if (btn.dataset.hours === 'lifetime') {
        input.value = '';
      } else {
        const target = new Date(Date.now() + Number(btn.dataset.hours) * 3600 * 1000);
        input.value = toLocalDatetimeValue(target);
      }
    });
  });

  document.getElementById('saveExpiryBtn').addEventListener('click', async () => {
    const val = document.getElementById('editExpiryInput').value;
    let updatedName = null;
    const ok = await mutateRecord((record) => {
      const user = record.users.find((u) => u.uuid === editingUserUuid);
      if (!user) return false;
      user.expiresAt = val ? new Date(val).toISOString() : null;
      updatedName = user.name;
    });
    if (!ok) return;
    if (!updatedName) {
      showToast('User was removed on another device', 'info');
    } else {
      showToast(`Updated expiry for ${updatedName}`, 'success');
    }
    closeModal('expiryModal');
  });

  // Verify UUID Modal
  document.getElementById('openVerifyBtn').addEventListener('click', () => {
    document.getElementById('verifyResult').classList.remove('show');
    openModal('verifyModal');
  });

  document.getElementById('runVerifyBtn').addEventListener('click', () => {
    const uuid = document.getElementById('verifyUuidInput').value.trim().toLowerCase();
    const box = document.getElementById('verifyResult');
    const user = users.find((u) => u.uuid.toLowerCase() === uuid);

    box.classList.add('show');
    if (!user) {
      box.innerHTML = `<span class="badge badge-banned">NOT FOUND</span><p style="margin-top:8px;font-size:0.84rem;">No user registered with this System UUID.</p>`;
      return;
    }

    const status = getUserStatus(user);
    const badgeClass = status === 'active' ? 'badge-active' : status === 'banned' ? 'badge-banned' : 'badge-expired';
    const label = status === 'active' ? 'AUTHORIZED' : status.toUpperCase();
    box.innerHTML = `
      <span class="badge ${badgeClass}">${label}</span>
      <p style="margin-top:8px;font-size:0.85rem;"><strong>User:</strong> ${escapeHtml(user.name)}</p>
      <p style="font-size:0.82rem;color:var(--text-secondary);"><strong>Expiry:</strong> ${user.expiresAt ? new Date(user.expiresAt).toLocaleString() : 'Lifetime'}</p>
    `;
  });

  // Snippets Modal
  document.getElementById('openSnippetBtn').addEventListener('click', () => {
    document.getElementById('secretKeyInput').value = secretKey;
    renderSnippet();
    openModal('snippetModal');
  });

  document.getElementById('copySecretBtn').addEventListener('click', () => {
    copyText(secretKey);
  });

  document.getElementById('regenSecretBtn').addEventListener('click', async () => {
    const newKey = generateSecretKey();
    const ok = await mutateRecord((record) => {
      record.secretKey = newKey;
    });
    if (!ok) return;
    secretKey = newKey;
    document.getElementById('secretKeyInput').value = secretKey;
    renderSnippet();
    showToast('Secret Key regenerated & synced', 'success');
  });

  document.querySelectorAll('#snippetTabs .filter-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#snippetTabs .filter-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      currentSnippetLang = tab.dataset.lang;
      renderSnippet();
    });
  });

  document.getElementById('copySnippetBtn').addEventListener('click', () => {
    copyText(document.getElementById('snippetCode').textContent);
  });

  // Close Modals
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
}

function renderSnippet() {
  const binId = config.binId || 'YOUR_BIN_ID';
  const key = config.masterKey || 'YOUR_X_MASTER_KEY';
  const sk = secretKey;
  const snippets = {
    csharp: `// UuidAuth.cs — Add to your C# .EXE or .DLL project
using System;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;

// Usage: var res = await UuidAuth.VerifyAsync();
// Configured with:
// BinId     = "${binId}"
// MasterKey = "${key}"
// SecretKey = "${sk}"
// (See UuidAuth.cs in your project folder for the full class)`,
    cpp: `// UuidAuth.h — Include in your C++ .EXE or .DLL project
#pragma once
// Link winhttp.lib
// Configured with:
// BIN_ID     = "${binId}"
// MASTER_KEY = "${key}"
// SECRET_KEY = "${sk}"
// Usage: if (!UuidAuth::VerifySystem()) { ExitProcess(1); }
// (See UuidAuth.h in your project folder for the full header)`,
    python: `import requests, subprocess
from datetime import datetime, timezone

BIN_ID = "${binId}"
MASTER_KEY = "${key}"

# Get Windows System UUID
uuid = subprocess.check_output("wmic csproduct get uuid").decode().split("\\n")[1].strip()

res = requests.get(f"https://api.jsonbin.io/v3/b/{BIN_ID}/latest", headers={"X-Master-Key": MASTER_KEY})
users = res.json()["record"].get("users", [])

user = next((u for u in users if u["uuid"].lower() == uuid.lower()), None)
if not user or user.get("banned"):
    raise SystemExit("Access Denied: Invalid or Banned UUID")
if user.get("expiresAt") and datetime.fromisoformat(user["expiresAt"].replace("Z", "+00:00")) <= datetime.now(timezone.utc):
    raise SystemExit("Access Denied: License Expired")

print(f"Authorized: {user['name']}")`,
    node: `const { execSync } = require("child_process");

const BIN_ID = "${binId}";
const MASTER_KEY = "${key}";

async function verifySystem() {
  const uuid = execSync("wmic csproduct get uuid").toString().split("\\n")[1].trim();
  const res = await fetch(\`https://api.jsonbin.io/v3/b/\${BIN_ID}/latest\`, {
    headers: { "X-Master-Key": MASTER_KEY }
  });
  const { record } = await res.json();
  const user = (record.users || []).find(u => u.uuid.toLowerCase() === uuid.toLowerCase());

  if (!user || user.banned) throw new Error("Access Denied: Invalid or Banned");
  if (user.expiresAt && new Date(user.expiresAt) <= new Date()) throw new Error("Access Denied: Expired");
  console.log("Authorized:", user.name);
}
verifySystem();`,
    powershell: `$BinId = "${binId}"
$MasterKey = "${key}"
$Uuid = (Get-CimInstance Win32_ComputerSystemProduct).UUID

$Res = Invoke-RestMethod -Uri "https://api.jsonbin.io/v3/b/$BinId/latest" -Headers @{ "X-Master-Key" = $MasterKey }
$User = $Res.record.users | Where-Object { $_.uuid -eq $Uuid }

if (-not $User -or $User.banned) { Write-Error "Access Denied: Invalid or Banned"; exit 1 }
if ($User.expiresAt -and [datetime]$User.expiresAt -le (Get-Date)) { Write-Error "Access Denied: Expired"; exit 1 }
Write-Host "Authorized: $($User.name)"`
  };

  document.getElementById('snippetCode').textContent = snippets[currentSnippetLang];
}
