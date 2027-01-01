const LOCAL_STORAGE_OVERRIDES = 'anime_tracker_local_edits_v1';
const CONFIG_STORAGE_KEY = 'anime_tracker_supabase_cfg_v1';

let animes = [];
let supabase = null;
let currentUser = null;
let activeAnimeId = null;

const el = (id) => document.getElementById(id);

const DEFAULT_SUPABASE = {
  url: 'https://ntmeumklqdvwghxkgscq.supabase.co',
  key: 'sb_publishable_vQ4nMfRHQcl3GwXLhKCsmg_B3yI5rZO'
};

async function loadConfig() {
  try {
    const mod = await import('./config.js');
    if (mod?.SUPABASE_URL && mod?.SUPABASE_ANON_KEY) {
      return { url: mod.SUPABASE_URL, key: mod.SUPABASE_ANON_KEY };
    }
  } catch {
    // config.js absent — normal sur GitHub Pages
  }
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.url && parsed?.key) return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_SUPABASE;
}

async function initSupabase(cfg) {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  supabase = createClient(cfg.url, cfg.key);
  const { data } = await supabase.auth.getSession();
  currentUser = data?.session?.user ?? null;
  supabase.auth.onAuthStateChange((_event, session) => {
    currentUser = session?.user ?? null;
    updateAuthUI();
  });
}

function updateAuthUI() {
  const badge = el('mode-badge');
  const btnAuth = el('btn-auth');
  if (!supabase) {
    badge.textContent = 'Mode local (navigateur)';
    btnAuth.hidden = true;
    return;
  }
  btnAuth.hidden = false;
  if (currentUser) {
    badge.textContent = `Connecté (${currentUser.email})`;
    btnAuth.textContent = 'Déconnexion';
  } else {
    badge.textContent = 'Supabase (lecture seule — connectez-vous pour éditer)';
    btnAuth.textContent = 'Connexion';
  }
}

async function loadAnimes() {
  if (supabase) {
    const { data, error } = await supabase
      .from('animes')
      .select('*')
      .order('id', { ascending: true });
    if (!error && Array.isArray(data)) {
      animes = data;
      return;
    }
    console.warn('Erreur Supabase, repli sur data/anime.json:', error);
  }

  const res = await fetch('./data/anime.json');
  const base = await res.json();
  let overrides = {};
  try {
    overrides = JSON.parse(localStorage.getItem(LOCAL_STORAGE_OVERRIDES) || '{}');
  } catch {
    overrides = {};
  }
  animes = base.map((item) => ({ ...item, ...(overrides[item.id] || {}) }));
}

function computeStats(list) {
  let watched = 0;
  let watching = 0;
  let plan = 0;
  let episodes = 0;

  for (const a of list) {
    if (a.watch_status === 'Vu') watched++;
    else if (a.watch_status === 'En cours') watching++;
    else if (a.watch_status === 'Pas vu') plan++;
    episodes += Number(a.current_episode) || 0;
  }

  el('stat-total').textContent = String(list.length);
  el('stat-watched').textContent = String(watched);
  el('stat-watching').textContent = String(watching);
  el('stat-plan').textContent = String(plan);
  el('stat-episodes').textContent = String(episodes);
}

function priorityRank(p) {
  if (p === 'Haute') return 3;
  if (p === 'Normale') return 2;
  return 1;
}

function getFilteredAnimes() {
  const q = el('search-input').value.trim().toLowerCase();
  const fWatch = el('filter-watch').value;
  const fPrio = el('filter-priority').value;
  const fFmt = el('filter-format').value;
  const fAir = el('filter-airing').value;
  const sortBy = el('sort-by').value;

  const filtered = animes.filter((a) => {
    if (fWatch && a.watch_status !== fWatch) return false;
    if (fPrio && a.priority !== fPrio) return false;
    if (fFmt && a.format !== fFmt) return false;
    if (fAir && a.airing_status !== fAir) return false;
    if (q) {
      const hay = `${a.title} ${a.japanese_title} ${a.genres}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sortBy) {
      case 'anilist-desc':
        return (Number(b.anilist_score) || 0) - (Number(a.anilist_score) || 0);
      case 'personal-desc':
        return (Number(b.personal_score) || 0) - (Number(a.personal_score) || 0);
      case 'title-asc':
        return a.title.localeCompare(b.title, 'fr');
      case 'priority-desc':
        return priorityRank(b.priority) - priorityRank(a.priority);
      default:
        return a.id - b.id;
    }
  });

  return filtered;
}

function makeBadge(text, cls) {
  const span = document.createElement('span');
  span.className = cls ? `badge ${cls}` : 'badge';
  span.textContent = text;
  return span;
}

function watchBadgeClass(status) {
  if (status === 'Vu') return 'badge-vu';
  if (status === 'En cours') return 'badge-encours';
  if (status === 'Abandonné') return 'badge-abandon';
  return '';
}

function renderList() {
  const list = getFilteredAnimes();
  el('results-count').textContent = `${list.length} animé${list.length > 1 ? 's' : ''} affiché${list.length > 1 ? 's' : ''}`;

  const grid = el('anime-grid');
  const frag = document.createDocumentFragment();

  for (const a of list) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'anime-card';
    card.addEventListener('click', () => openDetailModal(a.id));

    const head = document.createElement('div');
    head.className = 'card-head';

    const titleWrap = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.className = 'card-title';
    h3.textContent = a.title;
    const jp = document.createElement('p');
    jp.className = 'card-jp';
    jp.textContent = a.japanese_title || '';
    titleWrap.append(h3, jp);

    const score = document.createElement('span');
    score.className = 'score-pill';
    score.textContent = a.anilist_score != null ? `★ ${a.anilist_score}` : '—';
    head.append(titleWrap, score);

    const badges = document.createElement('div');
    badges.className = 'badges-row';
    badges.append(makeBadge(a.watch_status || 'Pas vu', watchBadgeClass(a.watch_status)));
    if (a.priority === 'Haute') badges.append(makeBadge('Priorité Haute', 'badge-haute'));
    if (a.format) badges.append(makeBadge(a.format));
    if (a.airing_status) badges.append(makeBadge(a.airing_status));

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const epSpan = document.createElement('span');
    epSpan.textContent = `Ép. ${a.current_episode || 0} / ${a.total_episodes || '?'}`;
    const myScoreSpan = document.createElement('span');
    myScoreSpan.textContent = a.personal_score != null ? `Ma note : ${a.personal_score}/10` : (a.seasons_and_movies || '');
    meta.append(epSpan, myScoreSpan);

    card.append(head, badges, meta);
    frag.append(card);
  }

  grid.replaceChildren(frag);
}

function openDetailModal(id) {
  const a = animes.find((x) => x.id === id);
  if (!a) return;
  activeAnimeId = id;

  el('dlg-title').textContent = a.title;
  el('dlg-jp').textContent = a.japanese_title || '';
  el('dlg-synopsis').textContent = a.synopsis || 'Aucun synopsis disponible.';
  el('dlg-episodes').textContent = a.total_episodes || '—';
  el('dlg-seasons').textContent = a.seasons_and_movies || '—';
  el('dlg-genres').textContent = a.genres || '—';
  el('dlg-dates').textContent = `${a.start_date || '?'} → ${a.last_episode_date || '?'}`;
  el('dlg-upcoming').textContent = a.upcoming_release || 'Aucune annoncée';

  const link = el('dlg-link');
  if (a.anilist_url) {
    link.href = a.anilist_url;
    link.hidden = false;
  } else {
    link.hidden = true;
  }

  const badges = el('dlg-badges');
  badges.replaceChildren(
    makeBadge(a.format || 'Format inconnu'),
    makeBadge(a.airing_status || 'Statut inconnu'),
    makeBadge(a.anilist_score != null ? `AniList : ${a.anilist_score}/10` : 'Non noté')
  );

  el('edit-watch').value = a.watch_status || 'Pas vu';
  el('edit-episode').value = Number(a.current_episode) || 0;
  el('edit-score').value = a.personal_score != null ? String(a.personal_score) : '';
  el('edit-priority').value = a.priority || 'Normale';
  el('edit-uptodate').value = a.up_to_date || '';
  el('save-feedback').textContent = '';

  el('detail-dialog').showModal();
}

async function saveActiveAnime(event) {
  event.preventDefault();
  const a = animes.find((x) => x.id === activeAnimeId);
  if (!a) return;

  const scoreRaw = el('edit-score').value.trim();
  const patch = {
    watch_status: el('edit-watch').value,
    current_episode: Math.max(0, parseInt(el('edit-episode').value, 10) || 0),
    personal_score: scoreRaw === '' ? null : Math.min(10, Math.max(0, parseFloat(scoreRaw))),
    priority: el('edit-priority').value,
    up_to_date: el('edit-uptodate').value.trim()
  };

  if (supabase) {
    if (!currentUser) {
      el('auth-dialog').showModal();
      return;
    }
    const { error } = await supabase
      .from('animes')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', activeAnimeId);
    if (error) {
      el('save-feedback').textContent = `Erreur : ${error.message}`;
      return;
    }
  } else {
    let overrides = {};
    try {
      overrides = JSON.parse(localStorage.getItem(LOCAL_STORAGE_OVERRIDES) || '{}');
    } catch {
      overrides = {};
    }
    overrides[activeAnimeId] = patch;
    localStorage.setItem(LOCAL_STORAGE_OVERRIDES, JSON.stringify(overrides));
  }

  Object.assign(a, patch);
  computeStats(animes);
  renderList();
  el('save-feedback').textContent = 'Enregistré ✓';
}

function wireDialogBackdropClose(dialog) {
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}

async function bootstrap() {
  const cfg = await loadConfig();
  if (cfg) {
    await initSupabase(cfg);
  }
  updateAuthUI();
  await loadAnimes();
  computeStats(animes);
  renderList();

  ['search-input', 'filter-watch', 'filter-priority', 'filter-format', 'filter-airing', 'sort-by'].forEach((id) => {
    el(id).addEventListener('input', renderList);
    el(id).addEventListener('change', renderList);
  });

  el('edit-form').addEventListener('submit', saveActiveAnime);
  el('btn-ep-plus').addEventListener('click', () => {
    const input = el('edit-episode');
    input.value = String((parseInt(input.value, 10) || 0) + 1);
  });

  el('btn-auth').addEventListener('click', async () => {
    if (currentUser && supabase) {
      await supabase.auth.signOut();
      updateAuthUI();
    } else {
      el('auth-error').textContent = '';
      el('auth-dialog').showModal();
    }
  });

  el('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) return;
    const email = el('auth-email').value.trim();
    const password = el('auth-password').value;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      el('auth-error').textContent = error.message;
    } else {
      el('auth-dialog').close();
      updateAuthUI();
    }
  });

  el('btn-settings').addEventListener('click', async () => {
    const c = await loadConfig();
    el('cfg-url').value = c?.url || '';
    el('cfg-key').value = c?.key || '';
    el('settings-dialog').showModal();
  });

  el('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = el('cfg-url').value.trim();
    const key = el('cfg-key').value.trim();
    if (url && key) {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify({ url, key }));
    } else {
      localStorage.removeItem(CONFIG_STORAGE_KEY);
    }
    window.location.reload();
  });

  el('btn-reset-cfg').addEventListener('click', () => {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
    window.location.reload();
  });

  wireDialogBackdropClose(el('detail-dialog'));
  wireDialogBackdropClose(el('auth-dialog'));
  wireDialogBackdropClose(el('settings-dialog'));

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
