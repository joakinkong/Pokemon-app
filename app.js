/* =====================================================================
   app.js — Lógica de la Pokédex
   Bloques:
     1) CONFIG        constantes y colores de tipos
     2) ESTADO        variables de estado de la app
     3) STORAGE       favoritos en localStorage (con fallback a memoria)
     4) API           llamadas a la PokéAPI + manejo de errores
     5) RENDER        construir tarjetas y pintar la grilla
     6) MODAL         detalle de un Pokémon (descripción on-demand)
     7) ESTADOS UI    mostrar/ocultar loading, error, vacíos
     8) EVENTOS       búsqueda, cargar más, favoritos, reintentar
     9) INIT          arranque
   ===================================================================== */


/* =====================================================================
   1) CONFIG
   ===================================================================== */
const API = "https://pokeapi.co/api/v2";
const PAGE_SIZE = 24;            // cuántos se cargan por tanda
const MAX_POKEMON = 1025;        // tope aproximado de la dex nacional

// Colores oficiales por tipo (para las "chapitas")
const TYPE_COLORS = {
  normal: "#A8A77A", fire: "#EE8130", water: "#6390F0", electric: "#F7D02C",
  grass: "#7AC74C", ice: "#96D9D6", fighting: "#C22E28", poison: "#A33EA1",
  ground: "#E2BF65", flying: "#A98FF3", psychic: "#F95587", bug: "#A6B91A",
  rock: "#B6A136", ghost: "#735797", dragon: "#6F35FC", dark: "#705746",
  steel: "#B7B7CE", fairy: "#D685AD",
};

// Traducción de tipos al español (solo para mostrar)
const TYPE_ES = {
  normal: "normal", fire: "fuego", water: "agua", electric: "eléctrico",
  grass: "planta", ice: "hielo", fighting: "lucha", poison: "veneno",
  ground: "tierra", flying: "volador", psychic: "psíquico", bug: "bicho",
  rock: "roca", ghost: "fantasma", dragon: "dragón", dark: "siniestro",
  steel: "acero", fairy: "hada",
};


/* =====================================================================
   2) ESTADO
   ===================================================================== */
let offset = 0;            // desde qué índice pedir la próxima tanda
let favsOnly = false;      // ¿estamos mostrando solo favoritos?
let loadedIds = new Set(); // ids ya pintados (evita duplicados)

// Atajos al DOM
const $ = (sel) => document.querySelector(sel);
const grid       = $("#grid");
const elLoading  = $("#loading");
const elError    = $("#error");
const elNotFound = $("#not-found");
const elNoFavs   = $("#no-favs");
const btnMore    = $("#load-more");
const btnRetry   = $("#retry-btn");
const input      = $("#search-input");
const btnClear   = $("#search-clear");
const favToggle  = $("#fav-toggle");
const favCount   = $("#fav-count");
const modal      = $("#modal");
const modalBody  = $("#modal-body");


/* =====================================================================
   3) STORAGE — Favoritos
   Guardamos datos mínimos de cada favorito ({id,name,sprite,types}) para
   poder renderizar la vista de favoritos sin volver a pegarle a la API.
   Si localStorage no está disponible (modo incógnito / entorno bloqueado),
   caemos a un array en memoria para que la app NO se rompa.
   ===================================================================== */
const STORAGE_KEY = "pokedex_favs";
let memoryFallback = [];      // se usa solo si localStorage falla
let usingMemory = false;

function readFavs() {
  if (usingMemory) return [...memoryFallback];
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch (e) {
    // localStorage no disponible -> pasamos a memoria
    usingMemory = true;
    return [...memoryFallback];
  }
}

function writeFavs(list) {
  if (usingMemory) { memoryFallback = list; return; }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    usingMemory = true;
    memoryFallback = list;
  }
}

function isFav(id) {
  return readFavs().some((f) => f.id === id);
}

// Agrega o quita un favorito; devuelve el nuevo estado (true = quedó fav)
function toggleFav(poke) {
  let favs = readFavs();
  const exists = favs.some((f) => f.id === poke.id);
  if (exists) {
    favs = favs.filter((f) => f.id !== poke.id);
  } else {
    favs.push({ id: poke.id, name: poke.name, sprite: poke.sprite, types: poke.types });
  }
  writeFavs(favs);
  updateFavCount();
  return !exists;
}

function updateFavCount() {
  favCount.textContent = readFavs().length;
}


/* =====================================================================
   4) API — llamadas a la PokéAPI
   Cada función lanza error si la respuesta no es OK, así el catch de quien
   la llama puede mostrar el estado correspondiente.
   ===================================================================== */

// Helper genérico de fetch con chequeo de estado
async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Trae el detalle de un Pokémon y lo normaliza a la forma que usa la UI
async function fetchPokemon(idOrName) {
  const d = await getJSON(`${API}/pokemon/${idOrName}`);
  return {
    id: d.id,
    name: d.name,
    // sprite "oficial" si existe; si no, el clásico
    sprite:
      d.sprites.other?.["official-artwork"]?.front_default ||
      d.sprites.front_default ||
      "",
    types: d.types.map((t) => t.type.name),
    height: d.height,  // en decímetros
    weight: d.weight,  // en hectogramos
  };
}

// Trae una tanda de Pokémon (lista paginada) y luego sus detalles en paralelo
async function fetchPage(off, size) {
  const list = await getJSON(`${API}/pokemon?limit=${size}&offset=${off}`);
  // pedimos los detalles de todos en paralelo
  const detalles = await Promise.all(
    list.results.map((p) => fetchPokemon(p.name))
  );
  return detalles;
}

// Trae la descripción (flavor text) desde el endpoint de "species"
async function fetchDescription(id) {
  const sp = await getJSON(`${API}/pokemon-species/${id}`);
  // buscamos primero una entrada en español; si no hay, en inglés
  const entries = sp.flavor_text_entries;
  const es = entries.find((e) => e.language.name === "es");
  const en = entries.find((e) => e.language.name === "en");
  const raw = (es || en)?.flavor_text || "Sin descripción disponible.";
  // los textos traen saltos de línea raros (\n y \f): los limpiamos
  return raw.replace(/[\n\f\r]/g, " ").trim();
}


/* =====================================================================
   5) RENDER — tarjetas y grilla
   ===================================================================== */

// Devuelve el HTML de las "chapitas" de tipo
function typesHTML(types) {
  return types
    .map(
      (t) =>
        `<span class="type" style="background:${TYPE_COLORS[t] || "#777"}">${TYPE_ES[t] || t}</span>`
    )
    .join("");
}

// Crea el elemento de una tarjeta a partir de un objeto pokemon
function createCard(poke) {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.id = poke.id;

  const mainColor = TYPE_COLORS[poke.types[0]] || "#999";
  const num = String(poke.id).padStart(3, "0");

  card.innerHTML = `
    <div class="card__bg" style="background:${mainColor}"></div>
    <button class="card__fav ${isFav(poke.id) ? "is-fav" : ""}"
            aria-label="Marcar favorito" title="Favorito">★</button>
    <span class="card__num">N.º ${num}</span>
    <img class="card__img" src="${poke.sprite}" alt="${poke.name}" loading="lazy" />
    <h3 class="card__name">${poke.name}</h3>
    <div class="card__types">${typesHTML(poke.types)}</div>
  `;

  // click en la tarjeta -> abrir detalle
  card.addEventListener("click", () => openModal(poke));

  // click en la estrella -> toggle favorito (sin abrir el modal)
  card.querySelector(".card__fav").addEventListener("click", (ev) => {
    ev.stopPropagation();
    const nowFav = toggleFav(poke);
    ev.currentTarget.classList.toggle("is-fav", nowFav);
    // si estamos en la vista de favoritos y se quitó, sacamos la tarjeta
    if (favsOnly && !nowFav) {
      card.remove();
      if (!grid.children.length) showState("no-favs");
    }
  });

  return card;
}

// Pinta un array de pokemones en la grilla (append o reemplazo)
function renderCards(pokes, replace = false) {
  if (replace) { grid.innerHTML = ""; loadedIds.clear(); }
  pokes.forEach((p) => {
    if (loadedIds.has(p.id)) return; // evita duplicados
    loadedIds.add(p.id);
    grid.appendChild(createCard(p));
  });
}


/* =====================================================================
   6) MODAL — detalle con descripción
   ===================================================================== */
// Formatea altura (decímetros->m) y peso (hectogramos->kg). "…" mientras carga.
function fmtHeight(dm) { return dm ? (dm / 10).toFixed(1) + " m" : "…"; }
function fmtWeight(hg) { return hg ? (hg / 10).toFixed(1) + " kg" : "…"; }

async function openModal(poke) {
  const mainColor = TYPE_COLORS[poke.types[0]] || "#999";
  const num = String(poke.id).padStart(3, "0");

  // pintamos lo que ya tenemos; descripción y stats faltantes se cargan luego
  modalBody.innerHTML = `
    <div class="detail__hero" style="background:linear-gradient(180deg, ${mainColor}, ${mainColor}cc)">
      <div class="detail__num">N.º ${num}</div>
      <img class="detail__img" src="${poke.sprite}" alt="${poke.name}" />
      <h2 class="detail__name">${poke.name}</h2>
      <div class="detail__types">${typesHTML(poke.types)}</div>
    </div>
    <div class="detail__info">
      <div id="detail-desc" class="detail__desc"><div class="mini-spin"></div></div>
      <div class="detail__stats">
        <div class="detail__stat"><b id="detail-height">${fmtHeight(poke.height)}</b><span>Altura</span></div>
        <div class="detail__stat"><b id="detail-weight">${fmtWeight(poke.weight)}</b><span>Peso</span></div>
      </div>
      <button class="detail__favbtn ${isFav(poke.id) ? "is-fav" : ""}" id="detail-fav">
        ${isFav(poke.id) ? "★ En favoritos" : "☆ Agregar a favoritos"}
      </button>
    </div>
  `;
  modal.hidden = false;
  document.body.style.overflow = "hidden"; // bloquea scroll de fondo

  // botón favorito dentro del modal
  const favBtn = $("#detail-fav");
  favBtn.addEventListener("click", () => {
    const nowFav = toggleFav(poke);
    favBtn.classList.toggle("is-fav", nowFav);
    favBtn.textContent = nowFav ? "★ En favoritos" : "☆ Agregar a favoritos";
    // reflejar el cambio en la tarjeta de la grilla, si está visible
    const card = grid.querySelector(`.card[data-id="${poke.id}"] .card__fav`);
    if (card) card.classList.toggle("is-fav", nowFav);
  });

  // Si faltan altura/peso (caso típico: favorito guardado sin esos datos),
  // los traemos con un fetch del detalle y actualizamos los números.
  if (!poke.height || !poke.weight) {
    fetchPokemon(poke.id)
      .then((full) => {
        const h = $("#detail-height"), w = $("#detail-weight");
        if (h) h.textContent = fmtHeight(full.height);
        if (w) w.textContent = fmtWeight(full.weight);
      })
      .catch(() => {
        const h = $("#detail-height"), w = $("#detail-weight");
        if (h && h.textContent === "…") h.textContent = "—";
        if (w && w.textContent === "…") w.textContent = "—";
      });
  }

  // cargamos la descripción (segunda llamada); si falla, mensaje suave
  try {
    const desc = await fetchDescription(poke.id);
    const box = $("#detail-desc");
    if (box) box.textContent = desc;
  } catch (e) {
    const box = $("#detail-desc");
    if (box) box.textContent = "No pudimos cargar la descripción.";
  }
}

function closeModal() {
  modal.hidden = true;
  document.body.style.overflow = "";
}


/* =====================================================================
   7) ESTADOS UI — mostrar uno y ocultar el resto
   ===================================================================== */
function hideAllStates() {
  [elLoading, elError, elNotFound, elNoFavs].forEach((el) => (el.hidden = true));
}
function showState(which) {
  hideAllStates();
  if (which === "loading")   elLoading.hidden = false;
  if (which === "error")     elError.hidden = false;
  if (which === "not-found") elNotFound.hidden = false;
  if (which === "no-favs")   elNoFavs.hidden = false;
}


/* =====================================================================
   8) EVENTOS / FLUJOS
   ===================================================================== */

// --- Cargar la primera tanda (o reintentar tras un error) ---
async function loadInitial() {
  hideAllStates();
  grid.innerHTML = "";
  loadedIds.clear();
  offset = 0;
  btnMore.hidden = true;
  showState("loading");
  try {
    const pokes = await fetchPage(offset, PAGE_SIZE);
    hideAllStates();
    renderCards(pokes, true);
    offset += PAGE_SIZE;
    btnMore.hidden = offset >= MAX_POKEMON;
  } catch (e) {
    // error de red / API caída -> aviso + botón reintentar
    showState("error");
  }
}

// --- Cargar más (paginación) ---
async function loadMore() {
  btnMore.disabled = true;
  btnMore.textContent = "Cargando…";
  try {
    const pokes = await fetchPage(offset, PAGE_SIZE);
    renderCards(pokes);
    offset += PAGE_SIZE;
    btnMore.hidden = offset >= MAX_POKEMON;
  } catch (e) {
    showState("error"); // si falla, mostramos el error general
  } finally {
    btnMore.disabled = false;
    btnMore.textContent = "Cargar más";
  }
}

// --- Buscar por nombre o número ---
async function doSearch(term) {
  term = term.trim().toLowerCase();
  btnClear.hidden = term.length === 0;

  // si el campo queda vacío, volvemos a la grilla normal (o a favoritos)
  if (!term) {
    favsOnly ? renderFavs() : loadInitial();
    return;
  }

  hideAllStates();
  grid.innerHTML = "";
  loadedIds.clear();
  btnMore.hidden = true;
  showState("loading");

  try {
    const poke = await fetchPokemon(term);  // 404 si no existe
    hideAllStates();
    renderCards([poke], true);
  } catch (e) {
    // no se encontró -> "Pokémon no avistado"
    showState("not-found");
  }
}

// --- Mostrar solo favoritos (desde localStorage, sin red) ---
function renderFavs() {
  hideAllStates();
  btnMore.hidden = true;
  const favs = readFavs();
  if (!favs.length) { grid.innerHTML = ""; showState("no-favs"); return; }
  // los favoritos guardan sprite/types, pero no height/weight:
  // les ponemos 0 para que el modal no rompa (se ven como 0.0 hasta abrir detalle real)
  const normalized = favs.map((f) => ({ height: 0, weight: 0, ...f }));
  renderCards(normalized, true);
}

// --- Alternar entre "todos" y "solo favoritos" ---
function toggleFavView() {
  favsOnly = !favsOnly;
  favToggle.setAttribute("aria-pressed", String(favsOnly));
  input.value = "";
  btnClear.hidden = true;
  favsOnly ? renderFavs() : loadInitial();
}


/* =====================================================================
   9) INIT — registro de eventos y arranque
   ===================================================================== */
function bindEvents() {
  // búsqueda con un pequeño debounce (espera a que termines de tipear)
  let t;
  input.addEventListener("input", (e) => {
    clearTimeout(t);
    const val = e.target.value;
    t = setTimeout(() => doSearch(val), 450);
  });
  btnClear.addEventListener("click", () => { input.value = ""; doSearch(""); input.focus(); });

  btnMore.addEventListener("click", loadMore);
  btnRetry.addEventListener("click", () => (favsOnly ? renderFavs() : loadInitial()));
  favToggle.addEventListener("click", toggleFavView);

  // cerrar modal: botón, backdrop o tecla Escape
  modal.querySelectorAll("[data-close]").forEach((el) =>
    el.addEventListener("click", closeModal)
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) closeModal();
  });
}

function init() {
  bindEvents();
  updateFavCount();
  loadInitial();
}

// arrancamos cuando el DOM está listo
document.addEventListener("DOMContentLoaded", init);
