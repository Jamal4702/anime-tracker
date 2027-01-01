const LOCAL_STORAGE_OVERRIDES = 'anime_tracker_local_edits_v1';
const LOCAL_STORAGE_ADDED = 'anime_tracker_local_added_v1';
const LOCAL_STORAGE_DELETED = 'anime_tracker_local_deleted_v1';
const CONFIG_STORAGE_KEY = 'anime_tracker_supabase_cfg_v1';

const DEFAULT_SUPABASE = {
  url: 'https://ntmeumklqdvwghxkgscq.supabase.co',
  key: 'sb_publishable_vQ4nMfRHQcl3GwXLhKCsmg_B3yI5rZO'
};

const GENRE_FR = {
  Action: 'Action',
  Adventure: 'Aventure',
  Comedy: 'Comédie',
  Drama: 'Drame',
  Ecchi: 'Ecchi',
  Fantasy: 'Fantaisie',
  Horror: 'Horreur',
  'Mahou Shoujo': 'Magical Girl',
  Mecha: 'Mecha',
  Music: 'Musique',
  Mystery: 'Mystère',
  Psychological: 'Psychologique',
  Romance: 'Romance',
  'Sci-Fi': 'Science-Fiction',
  'Slice of Life': 'Tranche de vie',
  Sports: 'Sport',
  Supernatural: 'Surnaturel',
  Thriller: 'Thriller'
};

const FORMAT_FR = {
  TV: 'Série TV',
  TV_SHORT: 'Série TV (court)',
  MOVIE: 'Film',
  ONA: 'ONA',
  OVA: 'OAV',
  SPECIAL: 'Spécial'
};

const STATUS_FR = {
  FINISHED: 'Terminé',
  RELEASING: 'En cours',
  NOT_YET_RELEASED: 'À venir',
  HIATUS: 'En pause'
};

let animes = [];
let supabase = null;
let currentUser = null;
let activeAnimeId = null;
let toastTimer = null;

const el = (id) => document.getElementById(id);

function showToast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
}

function parseTotalEpisodes(val) {
  if (val == null) return null;
  const m = String(val).match(/^\d+/);
  return m ? parseInt(m[0], 10) : null;
}

function defaultUpToDate(airingStatus) {
  return airingStatus === 'Terminé' ? 'Oui' : 'Oui (sortis)';
}

/**
 * Automatismes intelligents partagés avec le trigger PostgreSQL.
 */
function applyWatchAutomation(anime, patch, prevStatus) {
  const total = parseTotalEpisodes(anime.total_episodes ?? patch.total_episodes);
  const airing = patch.airing_status ?? anime.airing_status;
  const next = { ...patch };

  if (next.watch_status === 'Vu' && prevStatus !== 'Vu') {
    if (total && total > 0) next.current_episode = total;
    if (!next.up_to_date) next.up_to_date = defaultUpToDate(airing);
  } else if (next.watch_status === 'Pas vu' && prevStatus !== 'Pas vu') {
    next.current_episode = 0;
    next.up_to_date = '';
  } else if (total && total > 0 && Number(next.current_episode) >= total && next.watch_status !== 'Abandonné') {
    next.current_episode = total;
    next.watch_status = 'Vu';
    if (!next.up_to_date) next.up_to_date = defaultUpToDate(airing);
  } else if (Number(next.current_episode) > 0 && next.watch_status === 'Pas vu') {
    next.watch_status = 'En cours';
  }
  return next;
}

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
    badge.textContent = `Connecté · ${currentUser.email}`;
    btnAuth.textContent = 'Déconnexion';
  } else {
    badge.textContent = 'Supabase (lecture seule — connectez-vous pour éditer)';
    btnAuth.textContent = 'Connexion';
  }
}

function readLocalJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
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
  const overrides = readLocalJson(LOCAL_STORAGE_OVERRIDES, {});
  const added = readLocalJson(LOCAL_STORAGE_ADDED, []);
  const deleted = new Set(readLocalJson(LOCAL_STORAGE_DELETED, []));

  animes = [...base, ...added]
    .filter((item) => !deleted.has(item.id))
    .map((item) => ({ ...item, ...(overrides[item.id] || {}) }));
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
      const hay = `${a.title || ''} ${a.japanese_title || ''} ${a.genres || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sortBy) {
      case 'id-desc':
        return b.id - a.id;
      case 'anilist-desc':
        return (Number(b.anilist_score) || 0) - (Number(a.anilist_score) || 0);
      case 'personal-desc':
        return (Number(b.personal_score) || 0) - (Number(a.personal_score) || 0);
      case 'title-asc':
        return (a.title || '').localeCompare(b.title || '', 'fr');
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
  return 'badge-pasvu';
}

function ensureAuthForWrite() {
  if (supabase && !currentUser) {
    el('auth-error').textContent = '';
    el('auth-dialog').showModal();
    return false;
  }
  return true;
}

async function persistPatch(anime, rawPatch) {
  if (!ensureAuthForWrite()) return null;
  const patch = applyWatchAutomation(anime, rawPatch, anime.watch_status);

  if (supabase) {
    const { data, error } = await supabase
      .from('animes')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', anime.id)
      .select()
      .single();
    if (error) {
      showToast(`Erreur : ${error.message}`);
      return null;
    }
    Object.assign(anime, data);
  } else {
    const overrides = readLocalJson(LOCAL_STORAGE_OVERRIDES, {});
    overrides[anime.id] = { ...(overrides[anime.id] || {}), ...patch };
    localStorage.setItem(LOCAL_STORAGE_OVERRIDES, JSON.stringify(overrides));
    Object.assign(anime, patch);
  }

  computeStats(animes);
  renderList();
  return anime;
}

function renderList() {
  const list = getFilteredAnimes();
  el('results-count').textContent = `${list.length} animé${list.length > 1 ? 's' : ''} affiché${list.length > 1 ? 's' : ''}`;

  const grid = el('anime-grid');
  const frag = document.createDocumentFragment();

  for (const a of list) {
    const card = document.createElement('article');
    card.className = 'anime-card';
    if (a.cover_color) card.style.setProperty('--card-accent', a.cover_color);

    // Poster button
    const posterBtn = document.createElement('button');
    posterBtn.type = 'button';
    posterBtn.className = 'poster-btn';
    posterBtn.setAttribute('aria-label', `Ouvrir ${a.title}`);
    posterBtn.addEventListener('click', () => openDetailModal(a.id));

    if (a.cover_image_url) {
      const img = document.createElement('img');
      img.className = 'poster-img';
      img.src = a.cover_image_url;
      img.alt = a.title;
      img.loading = 'lazy';
      img.decoding = 'async';
      posterBtn.append(img);
    } else {
      const fb = document.createElement('div');
      fb.className = 'poster-fallback';
      fb.textContent = a.title;
      posterBtn.append(fb);
    }

    const overlayTop = document.createElement('div');
    overlayTop.className = 'poster-overlay-top';
    overlayTop.append(makeBadge(a.watch_status || 'Pas vu', watchBadgeClass(a.watch_status)));
    const score = document.createElement('span');
    score.className = 'score-pill';
    score.textContent = a.anilist_score != null ? `★ ${a.anilist_score}` : '—';
    overlayTop.append(score);
    posterBtn.append(overlayTop);

    // Progress bar
    const totalNum = parseTotalEpisodes(a.total_episodes);
    const currEp = Number(a.current_episode) || 0;
    const pct = a.watch_status === 'Vu'
      ? 100
      : (totalNum && totalNum > 0 ? Math.min(100, Math.round((currEp / totalNum) * 100)) : 0);
    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${pct}%`;
    track.append(fill);

    // Body
    const body = document.createElement('div');
    body.className = 'card-body';

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.className = 'card-title-btn';
    titleBtn.addEventListener('click', () => openDetailModal(a.id));
    const h3 = document.createElement('h3');
    h3.className = 'card-title';
    h3.textContent = a.title;
    const jp = document.createElement('p');
    jp.className = 'card-jp';
    jp.textContent = a.japanese_title || '';
    titleBtn.append(h3, jp);

    const badges = document.createElement('div');
    badges.className = 'badges-row';
    if (a.priority === 'Haute') badges.append(makeBadge('★ Haute', 'badge-haute'));
    if (a.format) badges.append(makeBadge(a.format, 'badge-fmt'));
    if (a.airing_status) badges.append(makeBadge(a.airing_status, 'badge-airing'));
    if (a.personal_score != null) badges.append(makeBadge(`Moi: ${a.personal_score}/10`));

    // Footer + Quick Actions
    const footer = document.createElement('div');
    footer.className = 'card-footer';
    const epSpan = document.createElement('span');
    epSpan.className = 'ep-counter';
    epSpan.textContent = `Ép. ${currEp}/${a.total_episodes || '?'}`;

    const qActions = document.createElement('div');
    qActions.className = 'quick-actions';

    if (a.watch_status !== 'Vu') {
      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'btn-xs';
      plusBtn.title = 'Ajouter 1 épisode vu';
      plusBtn.textContent = '+1';
      plusBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const updated = await persistPatch(a, {
          watch_status: a.watch_status,
          current_episode: (Number(a.current_episode) || 0) + 1,
          up_to_date: a.up_to_date || ''
        });
        if (updated) {
          showToast(updated.watch_status === 'Vu'
            ? `${updated.title} terminé → Vu ✓`
            : `${updated.title} → Ép. ${updated.current_episode}`);
        }
      });

      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'btn-xs btn-xs-done';
      doneBtn.title = 'Marquer tout vu';
      doneBtn.textContent = '✓ Vu';
      doneBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const updated = await persistPatch(a, {
          watch_status: 'Vu',
          current_episode: a.current_episode,
          up_to_date: a.up_to_date || ''
        });
        if (updated) {
          showToast(`${updated.title} → Vu (${updated.current_episode} ép.) ✓`);
        }
      });

      qActions.append(plusBtn, doneBtn);
    }

    footer.append(epSpan, qActions);
    body.append(titleBtn, badges, footer);
    card.append(posterBtn, track, body);
    frag.append(card);
  }

  grid.replaceChildren(frag);
}

function openDetailModal(id) {
  const a = animes.find((x) => x.id === id);
  if (!a) return;
  activeAnimeId = id;

  const banner = el('dlg-banner');
  banner.style.backgroundColor = a.cover_color || 'var(--accent)';
  banner.style.backgroundImage = a.banner_image_url
    ? `url("${a.banner_image_url}")`
    : (a.cover_image_url ? `url("${a.cover_image_url}")` : 'none');

  const cover = el('dlg-cover');
  if (a.cover_image_url) {
    cover.src = a.cover_image_url;
    cover.alt = a.title;
    cover.hidden = false;
  } else {
    cover.hidden = true;
  }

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
    makeBadge(a.watch_status || 'Pas vu', watchBadgeClass(a.watch_status)),
    makeBadge(a.format || 'Format inconnu', 'badge-fmt'),
    makeBadge(a.airing_status || 'Statut inconnu', 'badge-airing'),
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
  const rawPatch = {
    watch_status: el('edit-watch').value,
    current_episode: Math.max(0, parseInt(el('edit-episode').value, 10) || 0),
    personal_score: scoreRaw === '' ? null : Math.min(10, Math.max(0, parseFloat(scoreRaw))),
    priority: el('edit-priority').value,
    up_to_date: el('edit-uptodate').value.trim()
  };

  const updated = await persistPatch(a, rawPatch);
  if (!updated) return;

  el('edit-watch').value = updated.watch_status;
  el('edit-episode').value = updated.current_episode;
  el('edit-uptodate').value = updated.up_to_date || '';
  el('save-feedback').textContent = 'Enregistré ✓';
  showToast(`${updated.title} mis à jour ✓`);
}

async function deleteActiveAnime() {
  const a = animes.find((x) => x.id === activeAnimeId);
  if (!a) return;
  if (!ensureAuthForWrite()) return;

  if (supabase) {
    const { error } = await supabase.from('animes').delete().eq('id', a.id);
    if (error) {
      showToast(`Erreur suppression : ${error.message}`);
      return;
    }
  } else {
    const deleted = new Set(readLocalJson(LOCAL_STORAGE_DELETED, []));
    deleted.add(a.id);
    localStorage.setItem(LOCAL_STORAGE_DELETED, JSON.stringify([...deleted]));
  }

  animes = animes.filter((x) => x.id !== a.id);
  computeStats(animes);
  renderList();
  el('confirm-delete-dialog').close();
  el('detail-dialog').close();
  showToast(`${a.title} supprimé`);
}

function cleanHtmlText(str) {
  if (!str) return '';
  return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatAniDate(d) {
  if (!d?.year) return '';
  const dd = d.day ? String(d.day).padStart(2, '0') : null;
  const mm = d.month ? String(d.month).padStart(2, '0') : null;
  if (dd && mm) return `${dd}/${mm}/${d.year}`;
  if (mm) return `${mm}/${d.year}`;
  return String(d.year);
}

async function searchAniList() {
  const queryText = el('anilist-search-input').value.trim();
  const box = el('anilist-results');
  if (!queryText) return;
  box.hidden = false;
  box.replaceChildren(makeBadge('Recherche sur AniList…'));

  const gql = `query ($s: String) {
    Page(page: 1, perPage: 6) {
      media(search: $s, type: ANIME, sort: SEARCH_MATCH) {
        id
        title { romaji english }
        format
        episodes
        status
        averageScore
        genres
        description(asHtml: false)
        siteUrl
        startDate { year month day }
        endDate { year month day }
        coverImage { large color }
        bannerImage
      }
    }
  }`;

  try {
    const resp = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gql, variables: { s: queryText } })
    });
    const json = await resp.json();
    const list = json?.data?.Page?.media || [];
    if (!list.length) {
      box.replaceChildren(makeBadge('Aucun résultat trouvé'));
      return;
    }

    const frag = document.createDocumentFragment();
    for (const m of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'anilist-hit';
      btn.addEventListener('click', () => fillAddFormFromAniList(m));

      if (m.coverImage?.large) {
        const img = document.createElement('img');
        img.src = m.coverImage.large;
        img.alt = '';
        btn.append(img);
      }

      const txt = document.createElement('div');
      const t = document.createElement('div');
      t.className = 'anilist-hit-title';
      t.textContent = m.title.english || m.title.romaji;
      const sub = document.createElement('div');
      sub.className = 'anilist-hit-sub';
      sub.textContent = `${FORMAT_FR[m.format] || m.format} · ${m.episodes || '?'} ép. · ${m.startDate?.year || '?'}`;
      txt.append(t, sub);
      btn.append(txt);
      frag.append(btn);
    }
    box.replaceChildren(frag);
  } catch {
    box.replaceChildren(makeBadge('Erreur réseau AniList'));
  }
}

function fillAddFormFromAniList(m) {
  el('add-title').value = m.title.english || m.title.romaji || '';
  el('add-jp').value = m.title.romaji || '';
  el('add-format').value = FORMAT_FR[m.format] || 'Série TV';
  el('add-episodes').value = m.episodes ? String(m.episodes) : '';
  el('add-airing').value = STATUS_FR[m.status] || 'Terminé';
  el('add-score').value = m.averageScore ? String(Math.round(m.averageScore) / 10) : '';
  el('add-genres').value = (m.genres || []).map((g) => GENRE_FR[g] || g).join(', ');
  el('add-cover').value = m.coverImage?.large || '';
  el('add-banner').value = m.bannerImage || '';
  el('add-color').value = m.coverImage?.color || '';
  el('add-anilist-url').value = m.siteUrl || '';
  el('add-start-date').value = formatAniDate(m.startDate);
  el('add-last-date').value = formatAniDate(m.endDate);
  el('add-seasons').value = m.format === 'MOVIE' ? '1 film' : '1 saison';
  el('add-synopsis').value = cleanHtmlText(m.description).slice(0, 450);
  el('anilist-results').hidden = true;
  showToast(`Fiche « ${m.title.english || m.title.romaji} » pré-remplie ✓`);
}

async function addNewAnime(event) {
  event.preventDefault();
  if (!ensureAuthForWrite()) return;
  el('add-error').textContent = '';

  const scoreRaw = el('add-score').value.trim();
  const baseRow = {
    title: el('add-title').value.trim(),
    japanese_title: el('add-jp').value.trim(),
    synopsis: el('add-synopsis').value.trim(),
    total_episodes: el('add-episodes').value.trim(),
    seasons_and_movies: el('add-seasons').value.trim() || (el('add-format').value === 'Film' ? '1 film' : '1 saison'),
    airing_status: el('add-airing').value,
    watch_status: el('add-watch').value,
    genres: el('add-genres').value.trim(),
    start_date: el('add-start-date').value.trim(),
    last_episode_date: el('add-last-date').value.trim(),
    upcoming_release: 'Aucune annoncée',
    up_to_date: '',
    anilist_score: scoreRaw === '' ? null : Math.min(10, Math.max(0, parseFloat(scoreRaw))),
    format: el('add-format').value,
    anilist_url: el('add-anilist-url').value.trim(),
    cover_image_url: el('add-cover').value.trim() || null,
    banner_image_url: el('add-banner').value.trim() || null,
    cover_color: el('add-color').value.trim() || null,
    current_episode: 0,
    personal_score: null,
    priority: el('add-priority').value
  };

  const finalRow = applyWatchAutomation(baseRow, baseRow, 'Pas vu');

  let inserted = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('animes')
      .insert(finalRow)
      .select()
      .single();
    if (error) {
      el('add-error').textContent = error.message;
      return;
    }
    inserted = data;
  } else {
    const maxId = animes.reduce((acc, x) => Math.max(acc, x.id || 0), 0);
    inserted = { ...finalRow, id: maxId + 1 };
    const added = readLocalJson(LOCAL_STORAGE_ADDED, []);
    added.push(inserted);
    localStorage.setItem(LOCAL_STORAGE_ADDED, JSON.stringify(added));
  }

  animes.push(inserted);
  computeStats(animes);
  renderList();
  el('add-form').reset();
  el('anilist-results').hidden = true;
  el('add-dialog').close();
  showToast(`« ${inserted.title} » ajouté ✓`);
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

  // Automatismes dans la modale d'édition
  el('edit-watch').addEventListener('change', () => {
    const a = animes.find((x) => x.id === activeAnimeId);
    if (!a) return;
    const status = el('edit-watch').value;
    const total = parseTotalEpisodes(a.total_episodes);
    if (status === 'Vu') {
      if (total && total > 0) el('edit-episode').value = String(total);
      el('edit-uptodate').value = defaultUpToDate(a.airing_status);
    } else if (status === 'Pas vu') {
      el('edit-episode').value = '0';
      el('edit-uptodate').value = '';
    }
  });

  el('edit-episode').addEventListener('input', () => {
    const a = animes.find((x) => x.id === activeAnimeId);
    if (!a) return;
    const ep = parseInt(el('edit-episode').value, 10) || 0;
    const total = parseTotalEpisodes(a.total_episodes);
    if (total && total > 0 && ep >= total && el('edit-watch').value !== 'Abandonné') {
      el('edit-watch').value = 'Vu';
      if (!el('edit-uptodate').value) el('edit-uptodate').value = defaultUpToDate(a.airing_status);
    } else if (ep > 0 && el('edit-watch').value === 'Pas vu') {
      el('edit-watch').value = 'En cours';
    }
  });

  el('btn-ep-plus').addEventListener('click', () => {
    const input = el('edit-episode');
    input.value = String((parseInt(input.value, 10) || 0) + 1);
    input.dispatchEvent(new Event('input'));
  });

  el('btn-mark-all').addEventListener('click', () => {
    const a = animes.find((x) => x.id === activeAnimeId);
    if (!a) return;
    const total = parseTotalEpisodes(a.total_episodes);
    if (total && total > 0) el('edit-episode').value = String(total);
    el('edit-watch').value = 'Vu';
    el('edit-uptodate').value = defaultUpToDate(a.airing_status);
  });

  el('edit-form').addEventListener('submit', saveActiveAnime);
  el('dlg-close-btn').addEventListener('click', () => el('detail-dialog').close());

  // Suppression
  el('btn-open-delete').addEventListener('click', () => {
    const a = animes.find((x) => x.id === activeAnimeId);
    if (!a) return;
    el('del-anime-name').textContent = a.title;
    el('confirm-delete-dialog').showModal();
  });
  el('btn-cancel-delete').addEventListener('click', () => el('confirm-delete-dialog').close());
  el('btn-confirm-delete').addEventListener('click', deleteActiveAnime);

  // Ajout
  el('btn-add-anime').addEventListener('click', () => {
    if (!ensureAuthForWrite()) return;
    el('add-error').textContent = '';
    el('anilist-results').hidden = true;
    el('add-dialog').showModal();
  });
  el('btn-anilist-search').addEventListener('click', searchAniList);
  el('anilist-search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      searchAniList();
    }
  });
  el('add-form').addEventListener('submit', addNewAnime);

  // Auth & Settings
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
      showToast('Connecté ✓');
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

  ['detail-dialog', 'confirm-delete-dialog', 'add-dialog', 'auth-dialog', 'settings-dialog'].forEach((id) => {
    wireDialogBackdropClose(el(id));
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
