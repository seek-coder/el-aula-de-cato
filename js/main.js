// WhatsApp links and currency toggle.

const WHATSAPP_NUMBER = "5491125345016";
const ARGENTINA_TIME_ZONES = ["America/Buenos_Aires", "America/Argentina/"];

const currencyFormatters = {
  ARS: new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }),
  USD: new Intl.NumberFormat("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }),
};

function formatPrice(amount, currency) {
  const formatted = currencyFormatters[currency].format(amount);
  // Always show two decimals for non-integer USD amounts (52,5 -> 52,50)
  const needsCents = currency === "USD" && !Number.isInteger(amount);
  const value = needsCents ? amount.toFixed(2).replace(".", ",") : formatted;
  return currency === "ARS" ? `$${value}` : `US$${value}`;
}

function setUpWhatsAppLinks() {
  document.querySelectorAll("[data-wa]").forEach((link) => {
    const message = link.dataset.wa;
    link.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    link.target = "_blank";
    link.rel = "noopener";
  });
}

function guessDefaultCurrency() {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const isArgentina = ARGENTINA_TIME_ZONES.some((zone) => timeZone.startsWith(zone));
  return isArgentina ? "ARS" : "USD";
}

function applyCurrency(currency) {
  const priceKey = currency === "ARS" ? "priceArs" : "priceUsd";

  document.querySelectorAll("[data-price-ars]").forEach((element) => {
    element.textContent = formatPrice(Number(element.dataset[priceKey]), currency);
  });

  document.querySelectorAll("[data-per-class]").forEach((element) => {
    const classCount = Number(element.dataset.perClass);
    const totalElement = element.previousElementSibling;
    const total = Number(totalElement.dataset[priceKey]);
    const perClass = Math.round((total / classCount) * 100) / 100;
    element.textContent = `por mes · ${formatPrice(perClass, currency)} por clase`;
  });

  document.querySelectorAll("[data-currency]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.currency === currency));
  });
}

function setUpCurrencyToggle() {
  document.querySelectorAll("[data-currency]").forEach((button) => {
    button.addEventListener("click", () => applyCurrency(button.dataset.currency));
  });
  applyCurrency(guessDefaultCurrency());
}

setUpWhatsAppLinks();
setUpCurrencyToggle();

// ---------- Carousels (topics and reviews) ----------
// Each [data-carousel-root] holds a track, arrows, a counter and dots. Dots and counter
// show the current card; arrows loop around. With autoplay (topics) it advances one card
// every few seconds, pauses on hover/focus and stops for good once the user moves it
// (arrows, dots or a horizontal swipe/scroll), so it never shifts a card someone is reading.
// It never moves on its own when the visitor prefers reduced motion.
// reviews.js calls setUpCarousel again each time it re-renders the reviews.

const CAROUSEL_INTERVAL_MS = 4000;
// Minimum horizontal finger travel that counts as swiping the carousel
const CAROUSEL_SWIPE_THRESHOLD_PX = 10;
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function setUpCarousel(carouselRoot, { autoplay = false } = {}) {
  const track = carouselRoot?.querySelector("[data-carousel-track]");
  if (!track || track.children.length === 0) return;

  // Hover/focus anywhere in the root (cards, arrows, dots) pauses the autoplay
  const pauseArea = carouselRoot;
  const cards = [...track.children];
  const prevButton = carouselRoot.querySelector("[data-carousel-prev]");
  const nextButton = carouselRoot.querySelector("[data-carousel-next]");
  const counter = carouselRoot.querySelector("[data-carousel-counter]");
  const dotsContainer = carouselRoot.querySelector("[data-carousel-dots]");

  const pauseReasons = new Set();
  let isVisible = false;
  let autoplayTimer = null;
  let scrollFrame = null;

  const cardStep = () => {
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    return cards[0].getBoundingClientRect().width + gap;
  };

  // The track ends with a spacer, so every card can snap to the start: index = scroll / step
  const currentIndex = () => {
    const index = Math.round(track.scrollLeft / cardStep());
    return Math.max(0, Math.min(cards.length - 1, index));
  };

  const goTo = (index) => {
    const wrapped = (index + cards.length) % cards.length;
    track.scrollTo({ left: wrapped * cardStep() });
  };

  const dots = cards.map((card, index) => {
    const title = card.dataset.carouselLabel ?? card.querySelector("h3")?.textContent ?? `${index + 1}`;
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "carousel__dot";
    dot.setAttribute("aria-label", `Ir a ${title}`);
    dot.addEventListener("click", () => {
      goTo(index);
      stopAutoplay();
    });
    dotsContainer?.append(dot);
    return dot;
  });

  const updateIndicators = () => {
    const index = currentIndex();
    dots.forEach((dot, dotIndex) => dot.setAttribute("aria-current", String(dotIndex === index)));
    if (counter) counter.textContent = `${index + 1} / ${cards.length}`;
  };

  track.addEventListener("scroll", () => {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(updateIndicators);
  }, { passive: true });

  function startAutoplay() {
    autoplayTimer = setInterval(() => {
      if (!isVisible || document.hidden || pauseReasons.size > 0) return;
      goTo(currentIndex() + 1);
    }, CAROUSEL_INTERVAL_MS);
  }

  function stopAutoplay() {
    clearInterval(autoplayTimer);
    autoplayTimer = null;
  }

  prevButton?.addEventListener("click", () => {
    goTo(currentIndex() - 1);
    stopAutoplay();
  });
  nextButton?.addEventListener("click", () => {
    goTo(currentIndex() + 1);
    stopAutoplay();
  });

  updateIndicators();
  if (!autoplay || prefersReducedMotion) return;

  const pause = (reason) => pauseReasons.add(reason);
  const resume = (reason) => pauseReasons.delete(reason);

  pauseArea.addEventListener("mouseenter", () => pause("hover"));
  pauseArea.addEventListener("mouseleave", () => resume("hover"));
  pauseArea.addEventListener("focusin", () => pause("focus"));
  pauseArea.addEventListener("focusout", () => resume("focus"));

  // A horizontal swipe or wheel/trackpad scroll on the track means the user took over.
  // Vertical page scrolling that passes over the carousel does not count.
  let touchStart = null;
  track.addEventListener("touchstart", (event) => {
    const touch = event.touches[0];
    touchStart = { x: touch.clientX, y: touch.clientY };
  }, { passive: true });
  track.addEventListener("touchmove", (event) => {
    if (!touchStart) return;
    const touch = event.touches[0];
    const deltaX = Math.abs(touch.clientX - touchStart.x);
    const deltaY = Math.abs(touch.clientY - touchStart.y);
    if (deltaX > CAROUSEL_SWIPE_THRESHOLD_PX && deltaX > deltaY) {
      stopAutoplay();
      touchStart = null;
    }
  }, { passive: true });
  track.addEventListener("wheel", (event) => {
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) stopAutoplay();
  }, { passive: true });

  // Only move while the carousel is on screen and the tab is visible
  new IntersectionObserver(([entry]) => {
    isVisible = entry.isIntersecting;
  }).observe(track);

  startAutoplay();
}

// ---------- Reveal on load / scroll ----------
// Elements with [data-reveal] fade and slide in the first time they enter the screen.
// Children of [data-reveal-stagger] do the same, one after another.

const REVEAL_STAGGER_MS = 70;
const REVEAL_MAX_DELAY_MS = 420;
// Keep in sync with the 500ms transition of [data-reveal] in styles.css
const REVEAL_DURATION_MS = 500;
const REVEAL_FINISH_MARGIN_MS = 100;

function setUpReveal() {
  document.querySelectorAll("[data-reveal-stagger]").forEach((group) => {
    [...group.children].forEach((child, index) => {
      child.setAttribute("data-reveal", "");
      child.style.setProperty("--reveal-delay", `${Math.min(index * REVEAL_STAGGER_MS, REVEAL_MAX_DELAY_MS)}ms`);
    });
  });

  const elements = document.querySelectorAll("[data-reveal]");
  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    elements.forEach((element) => element.removeAttribute("data-reveal"));
    return;
  }

  // Once shown, drop the reveal styles so hover transitions work as usual
  const finish = (element) => {
    element.removeAttribute("data-reveal");
    element.classList.remove("is-visible");
    element.style.removeProperty("--reveal-delay");
  };

  // threshold 0: elements taller than the screen (e.g. the reviews list) must still reveal
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const element = entry.target;
      observer.unobserve(element);
      element.classList.add("is-visible");
      const delay = parseFloat(element.style.getPropertyValue("--reveal-delay")) || 0;
      setTimeout(() => finish(element), REVEAL_DURATION_MS + delay + REVEAL_FINISH_MARGIN_MS);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0 });

  elements.forEach((element) => observer.observe(element));
}

// ---------- Smooth anchor scrolling ----------
// Slower, eased scrolling only for in-page links; the mouse wheel stays native.

const SCROLL_MIN_MS = 600;
const SCROLL_MAX_MS = 900;
const SCROLL_DISTANCE_FOR_MAX_PX = 3000;
// Keep in sync with the 1rem extra of scroll-padding-top in styles.css
const SCROLL_TARGET_GAP_PX = 16;

function easeInOutCubic(progress) {
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}

function setUpSmoothScroll() {
  const nav = document.querySelector(".nav");
  let animationFrame = null;

  const cancel = () => cancelAnimationFrame(animationFrame);
  // Any manual scroll intent stops the animation instead of fighting the user
  ["wheel", "touchstart", "keydown"].forEach((type) => window.addEventListener(type, cancel, { passive: true }));

  document.addEventListener("click", (event) => {
    // Let the browser handle new-tab/window clicks and other buttons
    const isPlainClick = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (!isPlainClick || event.defaultPrevented) return;
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute("href");
    if (hash.length < 2) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return;

    event.preventDefault();
    const navHeight = nav ? nav.getBoundingClientRect().height : 0;
    const startY = window.scrollY;
    const endY = target.getBoundingClientRect().top + startY - navHeight - SCROLL_TARGET_GAP_PX;
    const distance = endY - startY;
    const duration = SCROLL_MIN_MS + Math.min(Math.abs(distance) / SCROLL_DISTANCE_FOR_MAX_PX, 1) * (SCROLL_MAX_MS - SCROLL_MIN_MS);

    history.pushState(null, "", hash);
    // Move keyboard focus to the target without a second jump
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });

    cancel();
    if (prefersReducedMotion) {
      window.scrollTo(0, endY);
      return;
    }

    const startTime = performance.now();
    const step = (now) => {
      const progress = Math.min((now - startTime) / duration, 1);
      window.scrollTo(0, startY + distance * easeInOutCubic(progress));
      if (progress < 1) animationFrame = requestAnimationFrame(step);
    };
    animationFrame = requestAnimationFrame(step);
  });
}

// ---------- Mobile menu ----------
// Closes when a link is chosen, with Escape, on a click outside or when the
// screen grows back to the desktop layout.

// Exact complement of the mobile breakpoint; keep in sync with "max-width: 720px" in styles.css
const DESKTOP_MENU_QUERY = "not all and (max-width: 720px)";

function setUpMobileMenu() {
  const toggle = document.querySelector("[data-menu-toggle]");
  const menu = document.querySelector("[data-menu]");
  if (!toggle || !menu) return;

  const setOpen = (isOpen) => {
    menu.hidden = !isOpen;
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute("aria-label", isOpen ? "Cerrar menú" : "Abrir menú");
  };

  toggle.addEventListener("click", () => setOpen(menu.hidden));
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    setOpen(false);
    toggle.focus();
  });
  // pointerdown instead of click: iOS Safari does not fire click on non-interactive content
  document.addEventListener("pointerdown", (event) => {
    if (menu.hidden || menu.contains(event.target) || toggle.contains(event.target)) return;
    setOpen(false);
  });
  window.matchMedia(DESKTOP_MENU_QUERY).addEventListener("change", (event) => {
    if (event.matches) setOpen(false);
  });
}

// ---------- Hours picker ----------
// Each day in the schedule is a checkbox. Once at least one is checked, a button
// appears with a WhatsApp message asking for classes on those days and hours.

const HOURS_GREETING = "¡Hola! ¿Cómo estás?";
const HOURS_SIGN_OFF = "Mi nombre es ";

// "martes, jueves y sábado". Manual fallback for browsers without Intl.ListFormat,
// so an old browser never breaks the rest of the page.
function joinDays(days) {
  if ("ListFormat" in Intl) {
    return new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(days);
  }
  if (days.length === 1) return days[0];
  return `${days.slice(0, -1).join(", ")} y ${days[days.length - 1]}`;
}

// The schedule is a window, not the class length: the student picks a time inside it
const describeWindow = ({ from, to }) => `entre las ${from} y las ${to}`;

function buildHoursMessage(selectedDays) {
  // Group days that share the same window, keeping the week order
  const groups = new Map();
  selectedDays.forEach(({ day, from, to }) => {
    const key = `${from}-${to}`;
    if (!groups.has(key)) groups.set(key, { from, to, days: [] });
    groups.get(key).days.push(day);
  });

  let request;
  if (groups.size === 1) {
    const [group] = groups.values();
    request = `Me gustaría coordinar clases los días ${joinDays(group.days)}, en algún horario ${describeWindow(group)}.`;
  } else {
    const parts = [...groups.values()].map((group) => `${joinDays(group.days)} ${describeWindow(group)}`);
    request = `Me gustaría coordinar clases en algún horario de estos días: ${parts.join(", y ")}.`;
  }
  return `${HOURS_GREETING}\n\n${request}\n\n${HOURS_SIGN_OFF}`;
}

function setUpHoursPicker() {
  const list = document.querySelector("[data-hours]");
  const sendButton = document.querySelector("[data-hours-send]");
  if (!list || !sendButton) return;

  const inputs = [...list.querySelectorAll(".hours__input")];

  const update = () => {
    const selectedDays = inputs
      .filter((input) => input.checked)
      .map((input) => ({ day: input.dataset.day, from: input.dataset.from, to: input.dataset.to }));

    sendButton.hidden = selectedDays.length === 0;
    if (sendButton.hidden) return;

    const message = buildHoursMessage(selectedDays);
    sendButton.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  };

  list.addEventListener("change", update);
  // Browsers may restore checked boxes on back/forward navigation
  update();
}

setUpHoursPicker();
setUpCarousel(document.querySelector("#temas[data-carousel-root]"), { autoplay: true });
setUpReveal();
setUpSmoothScroll();
setUpMobileMenu();
