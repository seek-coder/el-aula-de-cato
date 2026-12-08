// Reviews section: summary, distribution, sub-ratings, tag chips, filters and cards.
// Data comes from data/reviews.json (approved reviews only, see scripts/import_reviews.py).
// Open the page with ?demo to preview the design with local sample data.
// Open it with ?resena to show the "Dejá tu reseña" button (link shared with students).

const CATALOG_URL = "data/catalog.json";
const REVIEWS_URL = "data/reviews.json";
const SAMPLE_REVIEWS_URL = "data/reviews.sample.json";
// Past this many reviews the dots get too long: the counter alone is clearer
const MAX_CAROUSEL_DOTS = 10;
const MAX_STARS = 5;
const MAX_CHIPS = 8;
const AVATAR_COLORS = ["#7aa2f7", "#bb9af7", "#9ece6a", "#e0af68", "#7dcfff", "#73dacb", "#ff9e64"];
const SORT_OPTIONS = [
  { key: "recent", label: "Más recientes" },
  { key: "best", label: "Mejor nota" },
];

const searchParams = new URLSearchParams(window.location.search);
const isDemo = searchParams.has("demo");
const isStudentLink = searchParams.has("resena");

const state = {
  catalog: null,
  reviews: [],
  filters: { subject: "all", level: "all", stars: null, tags: new Set(), sort: "recent" },
  isSample: false,
};

const root = document.getElementById("reviews-root");

// ---------- Helpers ----------

function el(tag, attributes = {}, children = []) {
  const element = document.createElement(tag);
  Object.entries(attributes).forEach(([name, value]) => {
    if (value === null || value === undefined || value === false) return;
    if (name === "class") element.className = value;
    else if (name === "text") element.textContent = value;
    else if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : value);
  });
  [].concat(children).forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
  return element;
}

function labelFor(list, key) {
  const item = list.find((entry) => entry.key === key);
  return item ? item.label : key;
}

function average(numbers) {
  if (numbers.length === 0) return 0;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

function formatScore(value) {
  return value.toFixed(1).replace(".", ",");
}

function parseLocalDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

const dateFormatter = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" });

function initials(name) {
  const parts = name.replace(/\./g, " ").trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0].toUpperCase());
  return letters.join("") || "?";
}

function avatarColor(name) {
  const hash = [...name].reduce((total, char) => total + char.charCodeAt(0), 0);
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function starsElement(value) {
  const percent = Math.max(0, Math.min(100, (value / MAX_STARS) * 100));
  const starsText = "★".repeat(MAX_STARS);
  return el("span", { class: "stars", role: "img", "aria-label": `${formatScore(value)} de ${MAX_STARS} estrellas` }, [
    starsText,
    el("span", { class: "stars__fill", style: `width: ${percent}%`, "aria-hidden": "true", text: starsText }),
  ]);
}

function isValidReview(review) {
  const hasRating = Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= MAX_STARS;
  const hasDate = typeof review.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(review.date);
  const hasText = typeof review.text === "string" && review.text.trim() !== "";
  const hasName = typeof review.name === "string" && review.name.trim() !== "";
  return hasRating && hasDate && hasText && hasName;
}

// ---------- Data ----------

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function loadReviews() {
  if (!isDemo) return fetchJson(REVIEWS_URL);
  try {
    const sample = await fetchJson(SAMPLE_REVIEWS_URL);
    state.isSample = true;
    return sample;
  } catch (error) {
    console.warn("Sample reviews not available, using real ones.", error);
    return fetchJson(REVIEWS_URL);
  }
}

function filteredReviews() {
  const { subject, level, stars, tags, sort } = state.filters;
  const result = state.reviews.filter((review) => {
    if (subject !== "all" && !subjectsOf(review).includes(subject)) return false;
    if (level !== "all" && review.level !== level) return false;
    if (stars !== null && review.rating !== stars) return false;
    const reviewTags = review.tags || [];
    return [...tags].every((tag) => reviewTags.includes(tag));
  });

  const byDateDesc = (a, b) => b.date.localeCompare(a.date);
  const byRatingDesc = (a, b) => b.rating - a.rating || byDateDesc(a, b);
  return result.sort(sort === "best" ? byRatingDesc : byDateDesc);
}

function hasActiveFilters() {
  const { subject, level, stars, tags } = state.filters;
  return subject !== "all" || level !== "all" || stars !== null || tags.size > 0;
}

// ---------- Rendering ----------

function renderEmptyState() {
  return el("div", { class: "card empty-state" }, [
    el("h3", { text: "Todavía no hay reseñas publicadas" }),
    el("p", { text: "Las clases recién arrancan. ¡Reservá tu clase y sé de los primeros en contar tu experiencia!" }),
  ]);
}

function renderSummary() {
  const { reviews, catalog } = state;
  const averageRating = average(reviews.map((review) => review.rating));

  const score = el("div", { class: "summary__score" }, [
    el("span", { class: "summary__average", text: formatScore(averageRating) }),
    starsElement(averageRating),
    el("span", { class: "summary__count", text: `${reviews.length} reseñas` }),
    el("span", { class: "verified", text: "✓ Reseñas de alumnos reales" }),
  ]);

  const distributionRows = [];
  for (let star = MAX_STARS; star >= 1; star -= 1) {
    const count = reviews.filter((review) => review.rating === star).length;
    const percent = Math.round((count / reviews.length) * 100);
    const isActive = state.filters.stars === star;
    distributionRows.push(
      el("button", {
        type: "button",
        class: "bar-row",
        "data-focus-key": `stars-${star}`,
        "aria-pressed": String(isActive),
        "aria-label": `${star} estrellas: ${percent}%. Filtrar`,
        onclick: () => {
          state.filters.stars = isActive ? null : star;
          render();
        },
      }, [
        el("span", { text: `${star} estrella${star === 1 ? "" : "s"}` }),
        el("span", { class: "bar" }, el("span", { class: "bar__fill", style: `width: ${percent}%; display: block` })),
        el("span", { class: "bar-row__value", text: `${percent}%` }),
      ]),
    );
  }

  const subratingRows = catalog.subratings
    .map(({ key, label }) => {
      const values = reviews
        .map((review) => review.subratings && review.subratings[key])
        .filter((value) => Number.isFinite(value));
      if (values.length === 0) return null;
      const value = average(values);
      return el("div", { class: "bar-row subrating-row" }, [
        el("span", { text: label }),
        el("span", { class: "bar" }, el("span", { class: "bar__fill bar__fill--blue", style: `width: ${(value / MAX_STARS) * 100}%; display: block` })),
        el("span", { class: "bar-row__value", text: formatScore(value) }),
      ]);
    })
    .filter(Boolean);

  return el("div", { class: "card reviews-summary" }, [
    score,
    el("div", {}, [el("p", { class: "summary__title", text: "Distribución" }), ...distributionRows]),
    subratingRows.length > 0
      ? el("div", { class: "summary__aspects" }, [el("p", { class: "summary__title", text: "Calificación por aspecto" }), ...subratingRows])
      : null,
  ]);
}

function renderChips() {
  const counts = new Map();
  state.reviews.forEach((review) => {
    (review.tags || []).forEach((tag) => counts.set(tag, (counts.get(tag) || 0) + 1));
  });
  if (counts.size === 0) return null;

  const sortedTags = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_CHIPS);
  const chips = sortedTags.map(([tag, count]) => {
    const isActive = state.filters.tags.has(tag);
    return el("button", {
      type: "button",
      class: "chip",
      "data-focus-key": `tag-${tag}`,
      "aria-pressed": String(isActive),
      onclick: () => {
        if (isActive) state.filters.tags.delete(tag);
        else state.filters.tags.add(tag);
        render();
      },
    }, [labelFor(state.catalog.tags, tag), el("span", { class: "chip__count", text: count })]);
  });
  return el("div", { class: "chips", role: "group", "aria-label": "Etiquetas frecuentes" }, chips);
}

function renderSelect(label, filterKey, options) {
  const select = el("select", {
    "data-focus-key": `select-${filterKey}`,
    onchange: (event) => {
      state.filters[filterKey] = event.target.value;
      render();
    },
  }, options.map(({ key, label: optionLabel }) =>
    el("option", { value: key, selected: state.filters[filterKey] === key, text: optionLabel }),
  ));
  return el("label", {}, [label, select]);
}

function renderFilters(visibleTotal) {
  const presentSubjects = state.catalog.subjects.filter(({ key }) => state.reviews.some((review) => subjectsOf(review).includes(key)));
  const presentLevels = state.catalog.levels.filter(({ key }) => state.reviews.some((review) => review.level === key));

  return el("div", { class: "filters" }, [
    renderSelect("Tema", "subject", [{ key: "all", label: "Todos" }, ...presentSubjects]),
    // The current form has no "Nivel" question: show the filter only when there is data
    presentLevels.length > 0 ? renderSelect("Nivel", "level", [{ key: "all", label: "Todos" }, ...presentLevels]) : null,
    renderSelect("Ordenar", "sort", SORT_OPTIONS),
    hasActiveFilters()
      ? el("button", {
          type: "button",
          class: "link-btn",
          text: "Limpiar filtros",
          onclick: () => {
            state.filters = { ...state.filters, subject: "all", level: "all", stars: null, tags: new Set() };
            render("select-subject");
          },
        })
      : null,
    el("span", { class: "filters__count", "aria-hidden": "true", text: `Mostrando ${visibleTotal} de ${state.reviews.length}` }),
  ]);
}

// Reviews list one or more topics; older data used a single "subject" key
function subjectsOf(review) {
  if (Array.isArray(review.subjects)) return review.subjects;
  return review.subject ? [review.subject] : [];
}

function renderReviewCard(review) {
  const { catalog } = state;
  const date = parseLocalDate(review.date);

  const meta = el("div", { class: "review__meta" }, [
    el("span", { class: "review__rating" }, [starsElement(review.rating), String(review.rating)]),
    el("time", { datetime: review.date, text: dateFormatter.format(date) }),
    review.level ? el("span", { text: labelFor(catalog.levels, review.level) }) : null,
  ]);

  const subjects = subjectsOf(review);
  const subjectTags = subjects.length > 0
    ? el("div", { class: "review__subjects" }, subjects.map((subject) =>
        el("span", { class: "subject-tag", text: labelFor(catalog.subjects, subject) })))
    : null;

  const tags = (review.tags || []).length > 0
    ? el("ul", { class: "review__tags" }, review.tags.map((tag) => el("li", { text: labelFor(catalog.tags, tag) })))
    : null;

  const reply = review.reply
    ? el("details", { class: "review__reply" }, [
        el("summary", { text: "Respuesta de Catriel" }),
        el("p", { text: review.reply }),
      ])
    : null;

  return el("article", { class: "card review" }, [
    el("div", { class: "review__head" }, [
      el("span", { class: "review__avatar", style: `background: ${avatarColor(review.name)}`, "aria-hidden": "true", text: initials(review.name) }),
      el("div", { class: "review__who" }, [
        el("span", { class: "review__name", text: review.name }),
        review.country ? el("span", { class: "review__country", text: review.country }) : null,
      ]),
    ]),
    meta,
    subjectTags,
    // Quote marks come from CSS so the student's text stays exactly as submitted
    el("blockquote", { class: "review__text" }, el("p", { text: review.text })),
    review.duration ? el("p", { class: "review__country", text: `Tomando clases: ${review.duration}` }) : null,
    tags,
    reply,
  ]);
}

function renderList(reviews) {
  if (reviews.length === 0) {
    return el("div", { class: "card empty-state" }, [
      el("h3", { text: "No hay reseñas con esos filtros" }),
      el("p", { text: "Probá con otra combinación o limpiá los filtros." }),
    ]);
  }

  // Same carousel as the topics (setUpCarousel in main.js), without autoplay: reviews are read
  const hasControls = reviews.length > 1;
  const cards = reviews.map((review) => {
    const card = renderReviewCard(review);
    card.dataset.carouselLabel = `reseña de ${review.name}`;
    return card;
  });

  return el("div", { class: "reviews-carousel", "data-carousel-root": "" }, [
    hasControls
      ? el("div", { class: "carousel__controls reviews-carousel__controls" }, [
          el("span", { class: "carousel__counter", "data-carousel-counter": "", "aria-hidden": "true" }),
          el("button", { type: "button", class: "carousel__btn", "data-carousel-prev": "", "aria-label": "Reseña anterior", text: "‹" }),
          el("button", { type: "button", class: "carousel__btn", "data-carousel-next": "", "aria-label": "Reseña siguiente", text: "›" }),
        ])
      : null,
    el("div", { class: "carousel carousel--reviews" }, el("div", { class: "carousel__track", "data-carousel-track": "" }, cards)),
    hasControls && reviews.length <= MAX_CAROUSEL_DOTS
      ? el("div", { class: "carousel__dots", "data-carousel-dots": "", role: "group", "aria-label": "Elegir reseña" })
      : null,
  ]);
}

function updateProfileRating(showSummary) {
  const profileRating = document.getElementById("profile-rating");
  if (!profileRating || !showSummary) return;
  const averageRating = average(state.reviews.map((review) => review.rating));
  profileRating.replaceChildren(
    starsElement(averageRating),
    `${formatScore(averageRating)} (${state.reviews.length} reseñas)`,
  );
  profileRating.hidden = false;
}

function announce(message) {
  const status = document.getElementById("reviews-status");
  if (status) status.textContent = message;
}

function render(fallbackFocusKey = null) {
  // Re-rendering replaces the controls, so keep keyboard focus on the equivalent one
  const focusKey = document.activeElement?.dataset?.focusKey ?? null;
  renderContent();
  setUpCarousel(root.querySelector("[data-carousel-root]"));
  const target = root.querySelector(`[data-focus-key="${focusKey}"]`)
    ?? (fallbackFocusKey && root.querySelector(`[data-focus-key="${fallbackFocusKey}"]`));
  if (target) target.focus();
}

function renderContent() {
  const { reviews, catalog } = state;

  if (reviews.length === 0) {
    root.replaceChildren(renderEmptyState());
    return;
  }

  const showSummary = reviews.length >= catalog.minReviewsForSummary;
  updateProfileRating(showSummary);

  if (!showSummary) {
    // Too few reviews for meaningful stats: show the cards only
    root.replaceChildren(renderList(filteredReviews()));
    return;
  }

  const visible = filteredReviews();
  announce(`Mostrando ${visible.length} de ${reviews.length} reseñas`);
  root.replaceChildren(renderSummary(), renderChips() || "", renderFilters(visible.length), renderList(visible));
}

function setUpReviewCta() {
  const cta = document.getElementById("review-cta");
  const formUrl = state.catalog.reviewFormUrl;
  if (!cta || !isStudentLink || !formUrl) return;
  cta.href = formUrl;
  cta.target = "_blank";
  cta.rel = "noopener";
  cta.hidden = false;
}

async function init() {
  try {
    const [catalog, reviews] = await Promise.all([fetchJson(CATALOG_URL), loadReviews()]);
    state.catalog = catalog;
    state.reviews = (Array.isArray(reviews) ? reviews : []).filter((review) => {
      const valid = isValidReview(review);
      if (!valid) console.warn("Skipping invalid review", review);
      return valid;
    });
  } catch (error) {
    console.error("Could not load reviews", error);
    root.replaceChildren(el("p", { class: "muted", text: "No se pudieron cargar las reseñas." }));
    return;
  }

  document.getElementById("demo-banner").hidden = !state.isSample;
  setUpReviewCta();
  render();
}

init();
