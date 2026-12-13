// ============================================================
// FRAGLINE — menu / UI system
// Login, navigation, play/queue/party, arsenal (3D preview),
// locker, shop, friends, profile, leaderboard, settings.
// Every control is wired to real functionality.
// ============================================================
import * as THREE from 'three';
import { buildEnvironment } from './materials.js';
import { WEAPON_LIST, getWeapon, SLOT_PRIMARY, SLOT_SECONDARY, SLOT_MELEE } from '../../shared/weapons.js';
import { buildWeaponModel } from './viewmodel.js';
import { MAP_LIST } from '../../shared/maps.js';

export const DEFAULT_SETTINGS = {
  sens: 1, adsSens: 1, fov: 90, invertY: false,
  chSize: 6, chGap: 4, chColor: '#ffffff',
  volMaster: 0.8, volSfx: 0.9, volMusic: 0.4, volUi: 0.7,
  shadows: true, particles: true, uiscale: 1,
  // phase 22 render features (each one is wired into the renderer)
  ambientOcclusion: true, ibl: true, bloom: true, exposure: 1.8,
  // 'auto' lets graphics.js pick a preset from detected hardware
  quality: 'auto', renderScale: 1, fpsCap: 0, showFps: false, dynamicRes: true,
  hudScale: 1, enemyColor: '#ff6b6b', killfeed: true, vignette: true, bob: true,
  // 'any' = vote for the map; otherwise the map the player wants to play
  mapPreference: 'any',
  // cross-platform input
  scheme: 'auto', touchControls: 'auto', touchSens: 1, padSens: 2.6, padDeadzone: 0.18,
  padMap: {}, lastScheme: null,
  // accessibility
  textScale: 'normal', contrast: false, battery: false,
};
export const DEFAULT_KEYBINDS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  jump: 'Space', crouch: 'KeyC', sprint: 'ShiftLeft',
  reload: 'KeyR', inspect: 'KeyF',
  slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3',
};
const KEY_LABELS = { forward: 'Move Forward', back: 'Move Back', left: 'Strafe Left', right: 'Strafe Right', jump: 'Jump', crouch: 'Crouch / Slide', sprint: 'Sprint', reload: 'Reload', inspect: 'Inspect Weapon', slot1: 'Primary', slot2: 'Secondary', slot3: 'Melee' };

const MODES_UI = [
  { id: '1v1', name: '1v1 Duel', desc: 'Pure skill. First to 5.', tag: 'SOLO' },
  { id: '2v2', name: '2v2 Team Duel', desc: 'Duo coordination. First to 15.', tag: 'TEAM' },
  { id: '3v3', name: '3v3 Team Battle', desc: 'Squad tactics. First to 25.', tag: 'TEAM' },
  { id: '4v4', name: '4v4 Team Battle', desc: 'Full squad warfare. First to 30.', tag: 'TEAM' },
  { id: 'ffa', name: 'Free For All', desc: 'Every player for themselves. First to 15.', tag: 'SOLO' },
  { id: 'tdm', name: 'Team Deathmatch', desc: '5v5 objective-less chaos. First to 40.', tag: 'TEAM' },
  { id: 'practice', name: 'Practice', desc: 'Train against bots. No stats affected.', tag: 'TRAINING' },
];

export class UI {
  constructor(net, audio, settings, keybinds, callbacks) {
    this.net = net; this.audio = audio;
    this.settings = settings; this.keybinds = keybinds;
    this.cb = callbacks; // { onEnterGame, onLogout }
    this.loginMode = 'login';
    this.selectedWeapon = 'vk7';
    this.arsenalFilter = 'all';
    this.shopFilter = 'all';
    this.previewSkin = 0;
    this.inspectT = 0;
    this.previewYaw = 0;
    this.previewPitch = 0;
    this.previewZoom = 1;
    this.previewDragging = false;
    this.partyCode = null;
    this.queuedMode = null;
    this.init();
  }

  $(id) { return document.getElementById(id); }
  $$(sel) { return [...document.querySelectorAll(sel)]; }
  toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    this.$('toasts').appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  init() {
    // ---- login ----
    const tabs = { login: 'tab-login', register: 'tab-register', guest: 'tab-guest' };
    this.loginTabs = tabs;
    for (const [mode, id] of Object.entries(tabs)) {
      this.$(id).onclick = () => {
        this.setLoginMode(mode);
        this.audio.uiClick();
      };
    }
    this.$('login-btn').onclick = () => this.doLogin();
    this.setLoginMode('login');
    this.$('login-pass').addEventListener('keydown', e => { if (e.key === 'Enter') this.doLogin(); });
    this.$('login-user').addEventListener('keydown', e => { if (e.key === 'Enter') this.doLogin(); });

    // ---- nav ----
    document.querySelectorAll('[data-nav]').forEach(btn => {
      btn.onclick = () => { this.showPage(btn.dataset.nav); this.audio.uiClick(); };
    });
    this.$('logout-btn').onclick = () => { this.cb.onLogout(); };

    // ---- play ----
    this.buildModes();
    this.buildMapPicker();
    const privMap = this.$('private-map');
    privMap.innerHTML = MAP_LIST.map(m => `<option value="${m.id}">${m.name}</option>`).join('');
    // remember the host's last private-map choice
    const savedPriv = this.settings?.mapPreference;
    if (savedPriv && MAP_LIST.some(m => m.id === savedPriv)) privMap.value = savedPriv;
    this.$('cancel-queue').onclick = () => { this.net.send({ t: 'leaveQueue' }); this.setQueueUI(null); };

    // ---- instant match against bots (1v1 / 2v2 / 3v3) ----
    this.botMode = '2v2';
    for (const btn of this.$$('.bot-mode')) {
      btn.onclick = () => {
        this.botMode = btn.dataset.botMode;
        for (const b of this.$$('.bot-mode')) b.classList.toggle('active', b === btn);
        this.audio.uiClick();
      };
    }
    this.$('bots-start').onclick = () => {
      this.audio.uiClick();
      this.net.send({
        t: 'playBots',
        mode: this.botMode,
        difficulty: this.$('bots-difficulty').value,
        map: this.mapChoice(),
      });
    };
    this.$('party-create').onclick = () => this.net.send({ t: 'partyCreate' });
    // private matches
    const privMode = this.$('private-mode');
    privMode.innerHTML = MODES_UI.map(m => `<option value="${m.id}">${m.name}</option>`).join('');
    this.$('private-create').onclick = () => {
      this.net.send({ t: 'createPrivate', mode: privMode.value, map: this.$('private-map').value });
      this.audio.uiClick();
    };
    this.$('private-join').onclick = () => {
      const code = this.$('private-code').value.trim();
      if (!code) { this.toast('Enter a match code first'); return; }
      this.net.send({ t: 'joinPrivate', code });
      this.audio.uiClick();
    };
    this.$('party-join').onclick = () => { const c = this.$('party-code').value.trim(); if (c) this.net.send({ t: 'partyJoin', code: c }); };
    this.$('party-leave').onclick = () => this.net.send({ t: 'partyLeave' });
    this.net.on('party', (m) => this.updatePartyUI(m));

    // ---- play with friends ----
    this.$('private-copy-link').onclick = () => this.copyInviteLink('join', this.privateCode);
    this.$('party-copy-link').onclick = () => this.copyInviteLink('party', this.partyCode);
    this.$('invite-accept').onclick = () => this.acceptInvite();
    this.$('invite-dismiss').onclick = () => this.hideInvite();
    this.net.on('friendsStatus', (m) => this.renderFriends(m.friends));
    this.net.on('invited', (m) => this.showInvite(m));
    this.net.on('inviteSent', (m) => this.toast(`Invite sent to ${m.to}`));
    this.net.on('queueStatus', (m) => this.setQueueUI(m.mode));

    // ---- arsenal ----
    this.buildArsenal();
    this.$('wd-equip').onclick = () => this.equipWeapon();
    this.renderLoadoutBar();
    this.$('wd-inspect').onclick = () => { this.inspectT = 2.6; this.audio.inspect(); };
    this.$('wd-skin-prev').onclick = () => this.cycleSkin(-1);
    this.$('wd-skin-next').onclick = () => this.cycleSkin(1);

    // ---- locker ----
    this.$('avatar-save').onclick = () => {
      const color = parseInt(this.$('avatar-color').value.slice(1), 16);
      const accent = parseInt(this.$('avatar-accent').value.slice(1), 16);
      this.net.send({ t: 'setAvatar', avatar: { color, accent } });
      this.toast('Avatar saved');
      this.audio.uiClick();
    };
    const liveRecolor = () => { this.paintAvatarCard(); };
    this.$('avatar-color').oninput = liveRecolor;
    this.$('avatar-accent').oninput = liveRecolor;

    // ---- shop ----
    this.buildShop();

    // ---- friends ----
    this.$('friend-add').onclick = () => {
      const name = this.$('friend-name').value.trim();
      if (name) { this.net.send({ t: 'addFriend', username: name }); this.$('friend-name').value = ''; }
    };

    // ---- settings ----
    this.buildSettings();
    this.$('claim-daily').onclick = () => this.net.send({ t: 'claimDaily' });

    // ---- net events ----
    this.net.on('authOk', () => this.onLoggedIn());
    this.net.on('profile', (m) => {
      if (m.challenges) this.challenges = m.challenges;
      if (m.achievements) this.achievements = m.achievements;
      this.refreshProfileUI();
      this.refreshFriends();   // presence changes with every friend add/remove
    });
    this.net.on('stats', (m) => { this.challenges = m.challenges; this.achievements = m.achievements; this.renderStats(); });
    this.net.on('leaderboard', (m) => this.renderLeaderboard(m.entries));
    this.net.on('error', (m) => {
      this.toast(m.msg);
      this.$('login-error').textContent = m.msg;
      this.onLoginError(m.msg);
    });
    this.net.on('toast', (m) => this.toast(m.msg));
    this.net.on('privateRoom', (m) => {
      this.privateCode = m.code;
      this.$('private-code-display').innerHTML = `Match code <b>${m.code}</b> — share it so friends can join.`;
      this.renderInviteList();
    });
    this.net.on('mapVote', (m) => this.showMapVote(m));
    this.net.on('mapVoteUpdate', (m) => this.updateVoteCounts(m));
    this.net.on('matchStart', () => this.hideMapVote());
    this.net.on('matchStart', () => this.cb.onEnterGame());
  }

  // Switch between Sign In / Create Account / Guest, keeping the form honest:
  // each mode says what it does and the button changes label with it.
  setLoginMode(mode) {
    this.loginMode = mode;
    const tabs = this.loginTabs || { login: 'tab-login', register: 'tab-register', guest: 'tab-guest' };
    for (const [m, id] of Object.entries(tabs)) this.$(id).classList.toggle('active', m === mode);
    this.$('login-pass').style.display = mode === 'guest' ? 'none' : 'block';
    this.$('login-btn').textContent = mode === 'register' ? 'Create Account'
      : mode === 'guest' ? 'Play as Guest'
      : 'Enter FRAGLINE';
    const hint = this.$('login-hint');
    if (hint) {
      hint.textContent = mode === 'register'
        ? 'Pick any username and a password (4+ characters). Your progress is saved to it.'
        : mode === 'guest'
          ? 'Guest accounts are saved on this device — no password needed.'
          : 'New here? Choose "Create Account" first — signing in only works for accounts that exist.';
    }
    this.$('login-error').textContent = '';
  }

  doLogin() {
    const username = this.$('login-user').value.trim();
    const password = this.$('login-pass').value;
    this.$('login-error').textContent = '';
    if (!username) { this.$('login-error').textContent = 'Enter a username'; return; }
    if (this.loginMode === 'guest') { this.net.send({ t: 'guest', username }); return; }
    if (this.loginMode === 'register') {
      if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) {
        this.$('login-error').textContent = 'Username must be 3-16 letters, numbers or _';
        return;
      }
      if (password.length < 4) { this.$('login-error').textContent = 'Password must be at least 4 characters'; return; }
      this.net.send({ t: 'register', username, password });
      return;
    }
    if (!password) { this.$('login-error').textContent = 'Enter your password, or use the Guest tab'; return; }
    this.net.send({ t: 'auth', username, password });
  }

  // A failed sign-in for an unknown account is almost always someone who
  // meant to register: put them on the Create Account tab instead of leaving
  // them staring at "Account not found".
  onLoginError(msg) {
    if (this.loginMode !== 'login') return;
    if (!/Account not found/i.test(msg || '')) return;
    this.setLoginMode('register');
    // the username stays exactly as typed — only the tab changes
    this.$('login-error').textContent = 'No account with that name yet — pick a password and press Create Account.';
    try { this.$('login-pass').focus(); } catch { /* ignore */ }
  }

  onLoggedIn() {
    const p = this.net.profile;
    if (p.settings) Object.assign(this.settings, p.settings);
    this.applySettings();
    this.$('screen-login').classList.remove('active');
    this.$('screen-app').classList.add('active');
    this.refreshProfileUI();
    this.net.send({ t: 'getLeaderboard' });
    this.audio.init();
    this.audio.startMusic();
  }

  showPage(name) {
    document.querySelectorAll('.navbtn').forEach(b => b.classList.toggle('active', b.dataset.nav === name));
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const page = this.$('page-' + name);
    if (page) page.classList.add('active');
    if (name === 'arsenal') this.renderWeaponDetail();
    if (name === 'locker') this.renderAvatarPreview();
    if (name === 'shop') this.buildShop();
    if (name === 'profile') this.refreshProfileUI();
    if (name === 'friends') { this.paintFriends(); this.refreshFriends(); }
    if (name === 'play') { this.renderInviteList(); this.refreshFriends(); }
    if (name === 'leaderboard') this.net.send({ t: 'getLeaderboard' });
    if (name === 'stats') this.net.send({ t: 'getStats' });
    if (name === 'home') this.refreshProfileUI();
  }

  // ---------------- play / queue / party ----------------
  buildModes() {
    const grid = this.$('mode-grid');
    grid.innerHTML = '';
    for (const m of MODES_UI) {
      const card = document.createElement('button');
      card.className = 'mode-card';
      card.innerHTML = `<h3>${m.name}</h3><p>${m.desc}</p><span class="mode-tag">${m.tag}</span>`;
      card.onclick = () => {
        this.audio.uiClick();
        this.queuedMode = m.id;
        this.net.send({ t: 'queue', mode: m.id, map: this.mapChoice() });
        this.setQueueUI(m.id);
      };
      grid.appendChild(card);
    }
  }
  // 'any' = let the lobby vote; anything else is a map the player wants.
  mapChoice() {
    const pref = this.mapPreference || 'any';
    return pref === 'any' ? null : pref;
  }

  buildMapPicker() {
    const el = this.$('map-pick');
    if (!el) return;
    const entries = [{ id: 'any', name: 'Any map', desc: 'Lobby votes' }, ...MAP_LIST.map(m => ({ id: m.id, name: m.name, desc: m.theme || m.desc || '' }))];
    el.innerHTML = '';
    for (const entry of entries) {
      const btn = document.createElement('button');
      btn.className = 'map-card';
      btn.dataset.map = entry.id;
      btn.innerHTML = `<b>${entry.name}</b><span>${entry.desc}</span>`;
      btn.onclick = () => this.chooseMap(entry.id);
      el.appendChild(btn);
    }
    const saved = this.settings?.mapPreference;
    this.mapPreference = saved && entries.some(e => e.id === saved) ? saved : 'any';
    this.syncMapPicker();
  }

  chooseMap(id) {
    this.mapPreference = id;
    this.audio.uiClick();
    this.syncMapPicker();
    try {
      this.settings.mapPreference = id;
      localStorage.setItem('fragline-settings', JSON.stringify(this.settings));
    } catch { /* storage may be blocked */ }
    // already in a queue: requeue so the server sees the new choice
    if (this.queuedMode) {
      this.net.send({ t: 'leaveQueue' });
      this.net.send({ t: 'queue', mode: this.queuedMode, map: this.mapChoice() });
      this.setQueueUI(this.queuedMode);
    }
  }

  syncMapPicker() {
    const el = this.$('map-pick');
    if (!el) return;
    const pref = this.mapPreference || 'any';
    el.querySelectorAll('.map-card').forEach(card => {
      card.classList.toggle('selected', card.dataset.map === pref);
    });
    const note = this.$('map-choose-note');
    if (note) {
      note.textContent = pref === 'any'
        ? 'Pick the map yourself, or let the lobby vote.'
        : `You are choosing ${MAP_LIST.find(m => m.id === pref)?.name || pref} — no vote needed.`;
    }
  }

  setQueueUI(mode) {
    this.queuedMode = mode;
    this.$('queue-panel').classList.toggle('hidden', !mode);
    if (!mode) return;
    const modeName = MODES_UI.find(m => m.id === mode)?.name || mode;
    const pick = this.mapChoice?.();
    const map = pick ? MAP_LIST.find(m => m.id === pick) : null;
    this.$('queue-title').textContent = map
      ? `Finding ${modeName} match on ${map.name}…`
      : `Finding ${modeName} match…`;
    this.$('queue-status').textContent = map
      ? `Your map: ${map.name} — starting without a vote`
      : 'Searching for players';
  }
  updatePartyUI(m) {
    this.partyCode = m.code;
    this.$('party-info').textContent = m.code ? `Party ${m.code} — members: ${m.members.join(', ')}` : 'Solo — create or join a party to queue together.';
    this.$('party-leave').classList.toggle('hidden', !m.code);
    this.$('party-create').classList.toggle('hidden', !!m.code);
    this.$('party-copy-link').classList.toggle('hidden', !m.code);
    this.renderInviteList();
  }

  // ---------------- play with friends ----------------
  refreshFriends() {
    this.net.send({ t: 'friendsStatus' });
  }

  // Build a shareable link: /?join=CODE or /?party=CODE
  inviteLink(kind, code) {
    const base = `${location.origin}${location.pathname}`;
    return code ? `${base}?${kind}=${encodeURIComponent(code)}` : null;
  }

  async copyInviteLink(kind, code) {
    if (!code) { this.toast(kind === 'join' ? 'Host a private match first' : 'Create a party first'); return; }
    const link = this.inviteLink(kind, code);
    try {
      await navigator.clipboard.writeText(link);
      this.toast('Link copied — send it to a friend');
    } catch {
      // clipboard blocked (insecure origin / permissions): show it to copy by hand
      this.toast(link);
    }
    this.audio.uiClick();
  }

  renderFriends(list) {
    this.friendViews = list || [];
    this.paintFriends();
  }

  // Draw the friend rows from the last known presence. Called immediately when
  // the page opens so the list never flashes empty while the server replies.
  paintFriends() {
    const el = this.$('friend-list');
    if (el) {
      if (!this.friendViews.length) {
        el.innerHTML = '<div class="muted" style="padding:10px 0">No friends yet. Add players by username.</div>';
      } else {
        el.innerHTML = this.friendViews.map(f => `
          <div class="friend-row">
            <span class="friend-status ${f.online ? 'online' : 'offline'}"></span>
            <span class="friend-name">${f.name}</span>
            <span class="muted friend-state">${f.status}</span>
            ${f.canJoin ? `<button class="btn small primary" data-join="${f.privateCode}">Join</button>` : ''}
            <button class="btn small ghost" data-invite="${f.name}" ${f.online ? '' : 'disabled'}>Invite</button>
            <button class="btn small ghost" data-unfriend="${f.name}">Remove</button>
          </div>`).join('');
      }
      el.querySelectorAll('[data-unfriend]').forEach(b => {
        b.onclick = () => this.net.send({ t: 'removeFriend', username: b.dataset.unfriend });
      });
      el.querySelectorAll('[data-join]').forEach(b => {
        b.onclick = () => { this.net.send({ t: 'joinPrivate', code: b.dataset.join }); this.audio.uiClick(); };
      });
      el.querySelectorAll('[data-invite]').forEach(b => {
        b.onclick = () => this.inviteFriend(b.dataset.invite);
      });
    }
    this.renderInviteList();
  }

  inviteFriend(name) {
    this.net.send({ t: 'invite', to: name });
    this.audio.uiClick();
  }

  // the quick-invite list on the play page
  renderInviteList() {
    const el = this.$('friends-invite-list');
    if (!el) return;
    const views = this.friendViews || [];
    const hint = this.$('invite-hint');
    if (hint) {
      hint.textContent = this.privateCode
        ? `(match ${this.privateCode})`
        : this.partyCode ? `(party ${this.partyCode})` : '(host a private match first)';
    }
    if (!views.length) {
      el.innerHTML = '<span class="muted">No friends yet — add players on the Friends page.</span>';
      return;
    }
    el.innerHTML = views.map(f => `
      <span class="invite-chip ${f.online ? 'online' : 'offline'}">
        <span class="friend-status ${f.online ? 'online' : 'offline'}"></span>${f.name}
        <button class="btn small ghost" data-quick-invite="${f.name}" ${f.online ? '' : 'disabled'}>Invite</button>
      </span>`).join('');
    el.querySelectorAll('[data-quick-invite]').forEach(b => {
      b.onclick = () => this.inviteFriend(b.dataset.quickInvite);
    });
  }

  showInvite(m) {
    this.pendingInvite = m;
    const bar = this.$('invite-bar');
    if (!bar) return;
    const what = m.kind === 'party' ? `a party (${m.code})` : `a private match (${m.code})`;
    this.$('invite-text').textContent = `${m.from} invited you to ${what}`;
    bar.classList.remove('hidden');
    clearTimeout(this.inviteTimer);
    this.inviteTimer = setTimeout(() => this.hideInvite(), 30000);
    this.audio.uiClick();
  }

  hideInvite() {
    clearTimeout(this.inviteTimer);
    const bar = this.$('invite-bar');
    if (bar) bar.classList.add('hidden');
  }

  acceptInvite() {
    const inv = this.pendingInvite;
    this.hideInvite();
    if (!inv) return;
    if (inv.kind === 'party') this.net.send({ t: 'partyJoin', code: inv.code });
    else this.net.send({ t: 'joinPrivate', code: inv.code });
    this.audio.uiClick();
  }

  // ---------------- arsenal ----------------
  _slotOf(w) {
    if (SLOT_PRIMARY.includes(w.id)) return 'primary';
    if (SLOT_SECONDARY.includes(w.id)) return 'secondary';
    return 'melee';
  }

  buildArsenal() {
    const filters = this.$('arsenal-filters');
    if (filters) {
      const tabs = [
        ['all', `All (${WEAPON_LIST.length})`],
        ['primary', `Primary (${SLOT_PRIMARY.length})`],
        ['secondary', `Secondary (${SLOT_SECONDARY.length})`],
        ['melee', `Melee (${SLOT_MELEE.length})`],
      ];
      filters.innerHTML = '';
      for (const [key, label] of tabs) {
        const chip = document.createElement('button');
        chip.className = 'filter-chip' + (this.arsenalFilter === key ? ' active' : '');
        chip.textContent = label;
        chip.onclick = () => {
          this.arsenalFilter = key;
          const visible = WEAPON_LIST.filter(w => key === 'all' || this._slotOf(w) === key);
          if (visible.length && !visible.some(w => w.id === this.selectedWeapon)) this.selectedWeapon = visible[0].id;
          this.buildArsenal();
          this.renderWeaponDetail();
          this.audio.uiClick();
        };
        filters.appendChild(chip);
      }
    }

    const list = this.$('weapon-list');
    list.innerHTML = '';
    const profile = this.net.profile;
    for (const w of WEAPON_LIST) {
      if (this.arsenalFilter !== 'all' && this._slotOf(w) !== this.arsenalFilter) continue;
      const equipped = profile && (profile.loadout.primary === w.id || profile.loadout.secondary === w.id || profile.loadout.melee === w.id);
      const btn = document.createElement('button');
      btn.className = 'weapon-item' + (w.id === this.selectedWeapon ? ' selected' : '');
      btn.dataset.wid = w.id;
      btn.innerHTML = `${equipped ? '<span class="weq">EQUIPPED</span>' : ''}<div>${w.name}</div><div class="wcat">${w.category}</div>`;
      btn.onclick = () => { this.selectedWeapon = w.id; this.previewSkin = this.net.profile?.loadout.skin || 0; this.buildArsenal(); this.renderWeaponDetail(); this.audio.uiClick(); };
      list.appendChild(btn);
    }
  }
  renderWeaponDetail() {
    const w = getWeapon(this.selectedWeapon);
    const profile = this.net.profile;
    this.$('wd-name').textContent = w.name;
    const traits = [];
    if (w.burst) traits.push(`${w.burst}-round burst`);
    if (w.scoped) traits.push('Optical scope');
    if (w.pellets > 1) traits.push(`${w.pellets} pellets`);
    if (w.melee) traits.push('Melee');
    this.$('wd-cat').textContent = traits.length ? `${w.category} · ${traits.join(' · ')}` : w.category;
    const stats = [
      ['Damage', Math.min(100, w.damage * (w.pellets || 1) * 0.9)],
      ['Fire Rate', Math.min(100, w.fireRate / 9.2)],
      ['Range', Math.min(100, w.range / 2.2)],
      ['Control', Math.max(10, Math.min(100, 100 - (w.recoil || 0.2) * 28))],
      ['Mobility', Math.min(100, w.moveSpeed * 82)],
    ];
    this.$('wd-stats').innerHTML = stats.map(([n, v]) =>
      `<div class="stat-row"><span>${n}</span><div class="stat-track"><div class="stat-fill" style="width:${v}%"></div></div><span>${Math.round(v)}</span></div>`).join('');
    const owned = profile?.ownedSkins[w.id] || [];
    const skinIdx = this.previewSkin % w.skinColors.length;
    this.$('wd-skin-name').textContent = `Skin ${skinIdx + 1} ${owned.includes(skinIdx) ? '(owned)' : '(locked — shop)'}`;
    this.$('wd-owned').textContent = `Owned skins: ${owned.length ? owned.map(i => i + 1).join(', ') : 'default'}`;
    const equipped = profile && (profile.loadout.primary === w.id || profile.loadout.secondary === w.id || profile.loadout.melee === w.id);
    this.$('wd-equip').textContent = equipped ? 'Equipped ✓' : 'Equip';
    this.$('wd-equip').disabled = !!equipped;
    this.setupPreview(w, w.skinColors[skinIdx]);
  }
  setupPreview(weapon, color) {
    const canvas = this.$('weapon-preview');
    if (this.previewFailed) return; // WebGL unavailable: stats still shown
    if (!this.previewRenderer) {
      try {
        this.previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      } catch (err) {
        this.previewFailed = true;
        canvas.style.display = 'none';
        const note = document.createElement('div');
        note.className = 'muted preview-fallback';
        note.textContent = '3D preview unavailable — this device has no WebGL support. Weapon stats remain fully functional.';
        canvas.parentElement.appendChild(note);
        console.warn('[fragline] preview disabled:', err.message);
        return;
      }
      this.previewRenderer.setSize(520, 300, false);
      this.previewRenderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.previewRenderer.outputColorSpace = THREE.SRGBColorSpace;
      this.previewRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.previewRenderer.toneMappingExposure = 1.15;
      this.previewRenderer.shadowMap.enabled = true;
      this.previewRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.previewScene = new THREE.Scene();
      // studio lighting: key, warm rim and a soft sky-derived ambient
      this.previewScene.add(new THREE.HemisphereLight(0xbcd4ff, 0x141821, 0.85));
      const key = new THREE.DirectionalLight(0xffffff, 2.6);
      key.position.set(1.6, 3.4, 2.2);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -1; key.shadow.camera.right = 1;
      key.shadow.camera.top = 1; key.shadow.camera.bottom = -1;
      key.shadow.bias = -0.0008;
      this.previewScene.add(key);
      const rim = new THREE.DirectionalLight(0xff9a4a, 1.9); rim.position.set(-2, 1.2, -2); this.previewScene.add(rim);
      const fill = new THREE.DirectionalLight(0x6fa8ff, 0.7); fill.position.set(2, -1.5, 1); this.previewScene.add(fill);
      try {
        const env = buildEnvironment(this.previewRenderer, {
          width: 128, height: 64, skyTop: 0x1a2434, horizon: 0x4a5a72, ground: 0x0c0f14, haze: 0.4,
        });
        if (env) this.previewScene.environment = env.texture;
      } catch { /* IBL is optional in the menu */ }
      // shadow-catching floor so the weapon sits in the scene
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(6, 6),
        new THREE.MeshStandardMaterial({ color: 0x10141b, roughness: 0.55, metalness: 0.35 }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.28;
      floor.receiveShadow = true;
      this.previewScene.add(floor);
      this.previewCamera = new THREE.PerspectiveCamera(38, 520 / 300, 0.05, 12);
      this.previewPivot = new THREE.Group();
      this.previewScene.add(this.previewPivot);

      // Interactive 3D drag-to-orbit + scroll-to-zoom inspect
      let lastX = 0, lastY = 0;
      canvas.addEventListener('pointerdown', (e) => {
        this.previewDragging = true;
        lastX = e.clientX; lastY = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!this.previewDragging) return;
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX; lastY = e.clientY;
        this.previewYaw += dx * 0.012;
        this.previewPitch = Math.max(-0.9, Math.min(0.9, this.previewPitch + dy * 0.01));
      });
      const stopDrag = () => { this.previewDragging = false; };
      canvas.addEventListener('pointerup', stopDrag);
      canvas.addEventListener('pointercancel', stopDrag);
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.previewZoom = Math.max(0.6, Math.min(1.6, this.previewZoom + (e.deltaY > 0 ? 0.08 : -0.08)));
      }, { passive: false });
    }
    if (this.previewModel) this.previewPivot.remove(this.previewModel);
    this.previewModel = buildWeaponModel(weapon.id, color);
    this.previewModel.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    // centre and frame whatever the weapon's real length is
    const box = new THREE.Box3().setFromObject(this.previewModel);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.previewModel.position.sub(center);
    const fit = Math.max(size.z, size.x * 1.6, 0.42);
    this.previewBaseDist = fit * 1.45;
    this.previewZoom = 1;
    this.previewCamera.position.set(this.previewBaseDist * 0.62, this.previewBaseDist * 0.28, this.previewBaseDist * 0.72);
    this.previewCamera.lookAt(0, 0, 0);
    this.previewCamera.updateProjectionMatrix();
    this.previewPivot.add(this.previewModel);
    this.previewWeapon = weapon;
  }
  renderPreview(dt) {
    if (!this.previewRenderer || !this.$('page-arsenal').classList.contains('active')) return;
    const pivot = this.previewPivot || this.previewScene;
    if (this.previewModel) {
      if (!this.previewDragging) {
        this.previewYaw += dt * (this.inspectT > 0 ? 2.4 : 0.45);
      }
      this.previewModel.rotation.y = this.previewYaw;
      if (this.inspectT > 0) {
        this.inspectT -= dt;
        this.previewModel.rotation.x = this.previewPitch + Math.sin((2.6 - this.inspectT) * 2.2) * 0.35;
      } else {
        this.previewModel.rotation.x = this.previewPitch;
      }
    }
    if (this.previewCamera && this.previewBaseDist) {
      const dist = this.previewBaseDist * this.previewZoom;
      this.previewCamera.position.set(dist * 0.62, dist * 0.28, dist * 0.72);
      this.previewCamera.lookAt(0, 0, 0);
    }
    pivot.rotation.y = Math.sin(performance.now() * 0.0002) * 0.08;
    this.previewRenderer.render(this.previewScene, this.previewCamera);
  }
  cycleSkin(dir) {
    const w = getWeapon(this.selectedWeapon);
    this.previewSkin = (this.previewSkin + dir + w.skinColors.length) % w.skinColors.length;
    this.renderWeaponDetail();
    this.audio.uiClick();
  }
  // ---------------- loadout presets ----------------
  renderLoadoutBar() {
    const p = this.net.profile;
    const bar = this.$('loadout-bar');
    if (!p || !bar) return;
    const presets = p.loadouts || [p.loadout];
    const active = p.loadoutIndex || 0;
    bar.innerHTML = '';
    presets.forEach((preset, i) => {
      const btn = document.createElement('button');
      btn.className = 'loadout-tab' + (i === active ? ' active' : '');
      btn.innerHTML = `<b>${preset.name || 'Loadout ' + (i + 1)}</b>
        <span>${getWeapon(preset.primary).name} · ${getWeapon(preset.secondary).name} · ${getWeapon(preset.melee).name}</span>`;
      btn.onclick = () => {
        this.net.send({ t: 'selectLoadout', index: i });
        this.audio.uiClick();
      };
      bar.appendChild(btn);
    });
  }
  equipWeapon() {
    const w = getWeapon(this.selectedWeapon);
    const loadout = { ...this.net.profile.loadout, skin: this.previewSkin };
    if (SLOT_PRIMARY.includes(w.id)) loadout.primary = w.id;
    else if (SLOT_SECONDARY.includes(w.id)) loadout.secondary = w.id;
    else if (SLOT_MELEE.includes(w.id)) loadout.melee = w.id;
    this.net.send({ t: 'setLoadout', loadout });
    this.toast(`${w.name} equipped`);
    this.audio.equip();
  }

  // ---------------- locker ----------------
  // The locker edits operator colours only. We deliberately do not render a
  // player model here: players appear in the world only when the server has a
  // real player in the match.
  renderAvatarPreview() {
    const profile = this.net.profile;
    if (!profile) return;
    this.$('avatar-color').value = '#' + profile.avatar.color.toString(16).padStart(6, '0');
    this.$('avatar-accent').value = '#' + profile.avatar.accent.toString(16).padStart(6, '0');
    this.paintAvatarCard();
  }

  paintAvatarCard() {
    const card = this.$('avatar-card');
    if (!card) return;
    const body = this.$('avatar-color').value;
    const accent = this.$('avatar-accent').value;
    const bodyChip = card.querySelector('.ac-body');
    const accentChip = card.querySelector('.ac-accent');
    const visorChip = card.querySelector('.ac-visor');
    if (bodyChip) bodyChip.style.background = body;
    if (accentChip) accentChip.style.background = accent;
    if (visorChip) visorChip.style.background = `linear-gradient(90deg, ${body}, ${accent})`;
  }

  // ---------------- shop ----------------
  buildShop() {
    const filters = this.$('shop-filters');
    if (filters) {
      const tabs = [
        ['all', 'All Skins'],
        ['primary', 'Primary'],
        ['secondary', 'Secondary'],
        ['melee', 'Melee'],
      ];
      filters.innerHTML = '';
      for (const [key, label] of tabs) {
        const chip = document.createElement('button');
        chip.className = 'filter-chip' + (this.shopFilter === key ? ' active' : '');
        chip.textContent = label;
        chip.onclick = () => {
          this.shopFilter = key;
          this.buildShop();
          this.audio.uiClick();
        };
        filters.appendChild(chip);
      }
    }
    const grid = this.$('shop-grid');
    const profile = this.net.profile;
    if (!profile) return;
    grid.innerHTML = '';
    // ONE shared offscreen renderer (browsers cap WebGL contexts ~16)
    if (this.shopRendererUnavailable) return;
    if (!this.shopRenderer) {
      try {
        this.shopRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      } catch (err) {
        this.shopRendererUnavailable = true;
        console.warn('[fragline] shop previews disabled:', err.message);
        return;
      }
      this.shopRenderer.setSize(220, 90, false);
      this.shopRenderer.outputColorSpace = THREE.SRGBColorSpace;
      this.shopRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.shopRenderer.toneMappingExposure = 1.15;
      this.shopScene = new THREE.Scene();
      this.shopScene.add(new THREE.HemisphereLight(0xbcd4ff, 0x161a22, 0.9));
      const l = new THREE.DirectionalLight(0xffffff, 2.4); l.position.set(1, 2, 2); this.shopScene.add(l);
      const rl = new THREE.DirectionalLight(0xff9a4a, 1.4); rl.position.set(-1.5, 0.6, -1.5); this.shopScene.add(rl);
      try {
        const env = buildEnvironment(this.shopRenderer, {
          width: 96, height: 48, skyTop: 0x1a2434, horizon: 0x4a5a72, ground: 0x0c0f14,
        });
        if (env) this.shopScene.environment = env.texture;
      } catch { /* optional */ }
      this.shopCamera = new THREE.PerspectiveCamera(38, 220 / 90, 0.05, 10);
      this.shopCamera.position.set(0.34, 0.18, 0.46); this.shopCamera.lookAt(0, -0.02, -0.04);
    }
    for (const w of WEAPON_LIST) {
      if (this.shopFilter !== 'all' && this._slotOf(w) !== this.shopFilter) continue;
      w.skinColors.forEach((color, idx) => {
        if (idx === 0) return; // default skin free
        const owned = (profile.ownedSkins[w.id] || []).includes(idx);
        const price = 200 + idx * 150;
        const item = document.createElement('div');
        item.className = 'shop-item';
        item.innerHTML = `<h4>${w.name}</h4><div class="muted">Skin ${idx + 1}</div><canvas width="220" height="90"></canvas><div class="price">${owned ? 'Owned' : '◈ ' + price}</div>`;
        const btn = document.createElement('button');
        btn.className = 'btn small ' + (owned ? '' : 'primary');
        btn.textContent = owned ? 'Equip Skin' : 'Buy';
        btn.onclick = () => {
          if (owned) { this.net.send({ t: 'setLoadout', loadout: { ...profile.loadout, skin: idx } }); this.toast('Skin equipped'); }
          else this.net.send({ t: 'buySkin', weapon: w.id, skinIndex: idx });
          this.audio.uiClick();
        };
        item.appendChild(btn);
        grid.appendChild(item);
        // render model with shared renderer, copy into item canvas
        const model = buildWeaponModel(w.id, color);
        model.rotation.y = 0.5;
        this.shopScene.add(model);
        this.shopRenderer.render(this.shopScene, this.shopCamera);
        const c = item.querySelector('canvas');
        c.getContext('2d').drawImage(this.shopRenderer.domElement, 0, 0);
        this.shopScene.remove(model);
      });
    }
  }

  // ---------------- profile / friends / leaderboard ----------------
  // ---------------- map voting ----------------
  showMapVote(m) {
    this.voteId = m.voteId;
    this.voteOptions = m.options;
    this.voteCounts = {};
    this.voteEndsAt = m.endsAt;
    const wrap = this.$('vote-options');
    wrap.innerHTML = '';
    for (const opt of m.options) {
      const card = document.createElement('button');
      card.className = 'vote-card';
      card.dataset.map = opt.id;
      card.innerHTML = `<div class="vote-name">${opt.name}</div>
        <div class="muted">${opt.desc || ''}</div>
        <div class="vote-count" data-count="${opt.id}">0 votes</div>`;
      card.onclick = () => {
        if (this.votedFor) return;
        this.votedFor = opt.id;
        this.net.send({ t: 'voteMap', map: opt.id });
        wrap.querySelectorAll('.vote-card').forEach(c => c.classList.toggle('selected', c.dataset.map === opt.id));
        this.audio.uiClick();
      };
      wrap.appendChild(card);
    }
    this.votedFor = null;
    this.$('map-vote').classList.remove('hidden');
    if (this.voteTicker) clearInterval(this.voteTicker);
    this.voteTicker = setInterval(() => {
      const left = Math.max(0, Math.ceil((this.voteEndsAt - Date.now()) / 1000));
      const el = this.$('vote-timer');
      if (el) el.textContent = left;
      if (left <= 0 && this.voteTicker) { clearInterval(this.voteTicker); this.voteTicker = null; }
    }, 200);
  }

  updateVoteCounts(m) {
    if (m.voteId !== this.voteId) return;
    this.voteCounts = m.counts || {};
    for (const opt of this.voteOptions || []) {
      const el = document.querySelector(`[data-count="${opt.id}"]`);
      if (el) {
        const n = this.voteCounts[opt.id] || 0;
        el.textContent = n === 1 ? '1 vote' : `${n} votes`;
      }
    }
  }

  hideMapVote() {
    if (this.voteTicker) { clearInterval(this.voteTicker); this.voteTicker = null; }
    this.$('map-vote').classList.add('hidden');
  }

  // ---------------- statistics ----------------
  renderStats() {
    const p = this.net.profile;
    if (!p) return;
    const s = p.stats;
    const acc = s.shotsFired ? (s.shotsHit / s.shotsFired) * 100 : 0;
    const hs = s.kills ? (s.headshots / s.kills) * 100 : 0;
    const kd = s.deaths ? s.kills / s.deaths : s.kills;
    const wl = s.losses ? (s.wins / (s.wins + s.losses)) * 100 : (s.wins ? 100 : 0);
    const ch = this.challenges;
    const ach = this.achievements || [];
    const unlockedCount = ach.filter(a => a.unlocked).length;
    const last10 = p.recent.slice(0, 10);
    this.$('stats-body').innerHTML = `
      <div class="profile-grid">
        <div class="panel"><h3>Combat</h3>
          <div class="stat-row"><span>Kills</span><b>${s.kills}</b></div>
          <div class="stat-row"><span>Deaths</span><b>${s.deaths}</b></div>
          <div class="stat-row"><span>K/D Ratio</span><b>${kd.toFixed ? kd.toFixed(2) : kd}</b></div>
          <div class="stat-row"><span>Headshot Rate</span><b>${hs.toFixed(1)}%</b></div>
          <div class="stat-row"><span>Accuracy</span><b>${acc.toFixed(1)}%</b></div>
          <div class="stat-row"><span>Shots Fired / Hit</span><b>${s.shotsFired} / ${s.shotsHit}</b></div>
          <div class="stat-row"><span>Best Streak</span><b>${s.bestStreak || 0}</b></div>
        </div>
        <div class="panel"><h3>Career</h3>
          <div class="big-stat">Level ${s.level}</div>
          <div class="xp-bar"><div class="xp-fill" style="width:${Math.min(100, s.xp / (120 * Math.pow(s.level, 1.6)) * 100)}%"></div></div>
          <div class="muted" style="margin-bottom:10px">${s.xp} / ${Math.floor(120 * Math.pow(s.level, 1.6))} XP</div>
          <div class="stat-row"><span>Matches</span><b>${s.matches}</b></div>
          <div class="stat-row"><span>Wins</span><b>${s.wins}</b></div>
          <div class="stat-row"><span>Losses</span><b>${s.losses}</b></div>
          <div class="stat-row"><span>Win Rate</span><b>${wl.toFixed(1)}%</b></div>
          <div class="stat-row"><span>Credits</span><b>◈ ${s.credits}</b></div>
        </div>
        <div class="panel"><h3>Daily Challenges</h3>
          ${ch ? `<div class="muted" style="margin-bottom:8px">Resets daily • ${ch.day}</div>` +
            ch.list.map(c => {
              const pct = Math.min(100, (c.progress / c.target) * 100);
              return `<div class="challenge ${c.done ? 'done' : ''}">
                <div class="stat-row"><span>${c.name}</span><b>${c.done ? '✓ ◈' + c.reward : '◈ ' + c.reward}</b></div>
                <div class="xp-bar small"><div class="xp-fill" style="width:${pct}%"></div></div>
              </div>`;
            }).join('')
          : '<div class="muted">Loading challenges…</div>'}
        </div>
        <div class="panel"><h3>Achievements <span class="muted">${unlockedCount}/${ach.length || 0}</span></h3>
          ${ach.length ? ach.map(a => `<div class="achv ${a.unlocked ? 'unlocked' : ''}">
            <div><b>${a.name}</b><div class="muted">${a.desc}</div></div>
            <span class="pill">${a.unlocked ? '✓' : '◈ ' + a.reward}</span>
          </div>`).join('') : '<div class="muted">Loading achievements…</div>'}
        </div>
        <div class="panel wide"><h3>Recent Form <span class="muted">last ${last10.length}</span></h3>
          <div class="form-row">
            ${last10.length ? last10.map(r => `<div class="form-chip ${r.result === 'WIN' ? 'win' : 'loss'}" title="${r.mode} ${r.kills}K/${r.deaths}D">${r.result === 'WIN' ? 'W' : 'L'}</div>`).join('') : '<div class="muted">No matches played yet.</div>'}
          </div>
        </div>
      </div>`;
  }

  refreshProfileUI() {
    const p = this.net.profile;
    if (!p) return;
    const s = p.stats;
    this.$('tb-credits').textContent = `◈ ${s.credits}`;
    this.$('tb-level').textContent = `LV ${s.level}`;
    this.$('tb-name').textContent = p.username;
    this.renderLoadoutBar();
    // home
    this.$('home-loadout').innerHTML = ['primary', 'secondary', 'melee'].map(slot =>
      `<div><span>${slot}</span><b>${getWeapon(p.loadout[slot]).name}</b></div>`).join('') +
      `<div><span>skin</span><b>#${(p.loadout.skin || 0) + 1}</b></div>`;
    const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : s.kills;
    this.$('home-career').innerHTML = `
      <div class="big-stat">Level ${s.level}</div>
      <div class="xp-bar"><div class="xp-fill" style="width:${Math.min(100, s.xp / (120 * Math.pow(s.level, 1.6)) * 100)}%"></div></div>
      <div class="muted">${s.xp} XP to next level</div>
      <div class="row" style="margin-top:10px;gap:18px">
        <span>W <b>${s.wins}</b></span><span>L <b>${s.losses}</b></span><span>K <b>${s.kills}</b></span><span>D <b>${s.deaths}</b></span><span>K/D <b>${kd}</b></span>
      </div>`;
    this.$('daily-banner').classList.toggle('hidden', Date.now() - p.lastDaily < 20 * 3600 * 1000);
    // profile page
    this.$('profile-body').innerHTML = `
      <div class="profile-grid">
        <div class="panel"><h3>${p.username}</h3>
          <div class="big-stat">Level ${s.level}</div>
          <div class="xp-bar"><div class="xp-fill" style="width:${Math.min(100, s.xp / (120 * Math.pow(s.level, 1.6)) * 100)}%"></div></div>
          <div class="muted">${s.xp} XP • ◈ ${s.credits} credits</div>
          <div class="row" style="margin-top:12px;gap:16px">
            <span>Wins <b>${s.wins}</b></span><span>Losses <b>${s.losses}</b></span><span>Kills <b>${s.kills}</b></span><span>Deaths <b>${s.deaths}</b></span><span>Headshots <b>${s.headshots}</b></span>
          </div></div>
        <div class="panel"><h3>Recent Matches</h3>
          ${p.recent.length ? p.recent.map(r => `<div class="friend-row"><span>${r.mode} — ${r.result}</span><span class="muted">${r.kills}K / ${r.deaths}D</span></div>`).join('') : '<div class="muted">No matches yet. Hit Play!</div>'}
        </div>
        <div class="panel"><h3>Transactions</h3>
          ${p.transactions.length ? p.transactions.map(t => `<div class="friend-row"><span>${t.note}</span><span style="color:${t.amount >= 0 ? 'var(--good)' : 'var(--danger)'}">${t.amount >= 0 ? '+' : ''}${t.amount} ◈</span></div>`).join('') : '<div class="muted">No transactions yet.</div>'}
        </div>
      </div>`;
    // friends
    // the friends panel renders live presence; keep the stored names in sync
    if (!this.friendViews) this.friendViews = p.friends.map(name => ({ name, online: false, status: 'offline' }));
    this.buildArsenal();
  }
  renderLeaderboard(entries) {
    const me = this.net.profile?.username;
    const html = `<table class="board"><tr><th>#</th><th>Player</th><th>Level</th><th>Wins</th><th>Kills</th><th>K/D</th></tr>` +
      entries.map((e, i) => `<tr class="${e.username === me ? 'me' : ''}"><td>${i + 1}</td><td>${e.username}</td><td>${e.level}</td><td>${e.wins}</td><td>${e.kills}</td><td>${e.kd}</td></tr>`).join('') + `</table>`;
    this.$('leaderboard-body').innerHTML = html;
    this.$('home-leaderboard').innerHTML = entries.slice(0, 5).map((e, i) => `<div><span>${i + 1}. ${e.username}</span><span>LV ${e.level}</span></div>`).join('');
  }

  // ---------------- settings ----------------
  buildSettings() {
    const s = this.settings;
    const bind = (id, key, fmt = v => v) => {
      const el = this.$(id);
      el.value = s[key];
      this.$(id + '-v') && (this.$(id + '-v').textContent = fmt(s[key]));
      el.oninput = () => { s[key] = parseFloat(el.value); this.$(id + '-v') && (this.$(id + '-v').textContent = fmt(s[key])); this.saveSettings(); this.applySettings(); };
    };
    bind('set-sens', 'sens', v => v.toFixed(2));
    bind('set-adssens', 'adsSens', v => v.toFixed(2));
    bind('set-fov', 'fov', v => v);
    bind('set-chsize', 'chSize', v => v);
    bind('set-chgap', 'chGap', v => v);
    bind('set-vol-master', 'volMaster', v => Math.round(v * 100) + '%');
    bind('set-vol-sfx', 'volSfx', v => Math.round(v * 100) + '%');
    bind('set-vol-music', 'volMusic', v => Math.round(v * 100) + '%');
    bind('set-uiscale', 'uiscale', v => v.toFixed(2));
    bind('set-vol-ui', 'volUi', v => Math.round(v * 100) + '%');
    bind('set-hudscale', 'hudScale', v => v.toFixed(2));
    this.$('set-invert').checked = s.invertY;
    this.$('set-invert').onchange = e => { s.invertY = e.target.checked; this.saveSettings(); };
    this.$('set-chcolor').value = s.chColor;
    this.$('set-chcolor').oninput = e => { s.chColor = e.target.value; this.saveSettings(); };
    this.$('set-shadows').checked = s.shadows;
    this.$('set-shadows').onchange = e => { s.shadows = e.target.checked; this.saveSettings(); };
    this.$('set-particles').checked = s.particles;
    this.$('set-particles').onchange = e => { s.particles = e.target.checked; this.saveSettings(); this.applySettings(); };
    // graphics quality / render scale / frame cap
    const sel = (id, key, parse = String) => {
      const el = this.$(id);
      if (!el) return;
      el.value = String(s[key]);
      el.onchange = () => { s[key] = parse(el.value); this.saveSettings(); this.applySettings(); };
    };
    sel('set-quality', 'quality');
    sel('set-scheme', 'scheme');
    sel('set-textscale', 'textScale');
    bind('set-touchsens', 'touchSens', v => v.toFixed(2));
    bind('set-padsens', 'padSens', v => v.toFixed(1));
    bind('set-paddeadzone', 'padDeadzone', v => v.toFixed(2));
    bind('set-uiscale2', 'uiscale', v => v.toFixed(2));
    sel('set-renderscale', 'renderScale', parseFloat);
    sel('set-fpscap', 'fpsCap', parseInt);
    sel('set-enemycolor', 'enemyColor');
    const tog = (id, key, after) => {
      const el = this.$(id);
      if (!el) return;
      el.checked = !!s[key];
      el.onchange = () => { s[key] = el.checked; this.saveSettings(); this.applySettings(); after && after(); };
    };
    tog('set-ao', 'ambientOcclusion');
    tog('set-ibl', 'ibl');
    tog('set-bloom', 'bloom');
    bind('set-exposure', 'exposure', v => v.toFixed(2));
    tog('set-showfps', 'showFps');
    tog('set-dynamicres', 'dynamicRes');
    tog('set-contrast', 'contrast');
    tog('set-battery', 'battery');
    this.$('set-touchcontrols').checked = s.touchControls !== false && s.touchControls !== 'off';
    this.$('set-touchcontrols').onchange = (e) => {
      s.touchControls = e.target.checked ? 'on' : 'off';
      this.saveSettings(); this.applySettings();
    };
    this.$('set-touch-layout').onclick = () => {
      this.audio.uiClick();
      window.dispatchEvent(new CustomEvent('fragline-touch-layout'));
    };
    this.$('set-touch-reset').onclick = () => {
      this.audio.uiClick();
      window.dispatchEvent(new CustomEvent('fragline-touch-reset'));
    };
    tog('set-killfeed', 'killfeed');
    tog('set-vignette', 'vignette');
    tog('set-bob', 'bob');
    this.$('set-shadows').onchange = e => { s.shadows = e.target.checked; this.saveSettings(); this.applySettings(); };
    this.$('set-fullscreen').onclick = async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
        else await document.exitFullscreen();
        this.audio.uiClick();
      } catch (err) {
        this.toast('Fullscreen was blocked by the browser');
      }
    };
    // keybinds
    const list = this.$('keybind-list');
    list.innerHTML = '';
    for (const [action, label] of Object.entries(KEY_LABELS)) {
      const row = document.createElement('div');
      row.className = 'kb-row';
      row.innerHTML = `<span>${label}</span>`;
      const btn = document.createElement('button');
      btn.className = 'kb-btn'; btn.textContent = this.keybinds[action];
      btn.onclick = () => {
        btn.classList.add('listening'); btn.textContent = 'press key…';
        const handler = (e) => {
          e.preventDefault();
          this.keybinds[action] = e.code;
          btn.textContent = e.code; btn.classList.remove('listening');
          window.removeEventListener('keydown', handler, true);
          this.saveSettings();
          window.dispatchEvent(new CustomEvent('fragline-settings', { detail: this.settings }));
        };
        window.addEventListener('keydown', handler, true);
      };
      row.appendChild(btn);
      list.appendChild(row);
    }
  }
  showDetectedHardware(caps) {
    const el = this.$('set-detected');
    if (!el || !caps) return;
    const gpu = (caps.gpu || '').replace(/ANGLE \(|\)/g, '').slice(0, 46);
    el.textContent = `Detected: ${caps.platform} · ${caps.formFactor} · ${caps.tier} tier` +
      (gpu ? ` · ${gpu}` : '') + (caps.cores ? ` · ${caps.cores} cores` : '');
  }

  applySettings() {
    document.documentElement.style.setProperty('--uiscale', this.settings.uiscale);
    this.audio.setVolumes({
      master: this.settings.volMaster, sfx: this.settings.volSfx,
      music: this.settings.volMusic, ui: this.settings.volUi,
    });
    document.documentElement.style.setProperty('--hudscale', this.settings.hudScale);
    document.body.dataset.quality = this.settings.quality;
    document.body.dataset.showfps = this.settings.showFps ? '1' : '0';
    document.body.dataset.killfeed = this.settings.killfeed === false ? '0' : '1';
    document.body.dataset.vignette = this.settings.vignette === false ? '0' : '1';
    document.documentElement.dataset.textscale = this.settings.textScale || 'normal';
    document.documentElement.dataset.contrast = this.settings.contrast ? 'high' : 'normal';
    document.body.dataset.hudscale = this.settings.hudScale;
    localStorage.setItem('fragline-settings', JSON.stringify(this.settings));
    localStorage.setItem('fragline-keybinds', JSON.stringify(this.keybinds));
    window.dispatchEvent(new CustomEvent('fragline-settings', { detail: this.settings }));
  }
  saveSettings() {
    this.applySettings();
    this.net.send({ t: 'saveSettings', settings: this.settings });
  }
}
