/* Save the Plate - plain JavaScript
   Handles: storage, validation, rendering, filters, claim confirmation modal,
   pickup code verification, celebration/confetti, theme toggle, and auto-removal. */

// localStorage keys (names for our saved data in the browser).
const STORAGE_KEY = "saveThePlate.listings";
const THEME_KEY = "saveThePlate.theme";
const MEALS_SAVED_KEY = "saveThePlate.mealsSavedTotal";

// Claimed/expired cards are removed 5 minutes after that status moment.
const REMOVAL_DELAY_MS = 5 * 60 * 1000;

// Used by the confirmation modal so we know which listing the user is claiming.
let pendingClaimId = null;
// Prevents double-clicks from confirming the same claim twice.
let confirmBusy = false;

/* ---------- 1. Storage helpers ---------- */

function loadListings() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn("Could not read saved listings:", error);
    return [];
  }
}

function saveListings(listings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(listings));
}

// Escapes user text before putting it into HTML, to keep the page safe.
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function makeId() {
  return Date.now().toString() + "-" + Math.random().toString(36).slice(2, 7);
}

/* ---------- 2. Feedback / friendly warnings ---------- */

function showFeedback(message, type) {
  const banner = document.getElementById("feedback");
  const icon = type === "error" ? "⚠️ " : "✅ ";
  banner.textContent = icon + message;
  banner.className = "feedback feedback-" + type;
  banner.hidden = false;
  // Bring the message into view on small phones.
  banner.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/* ---------- 3. Time and status helpers ---------- */

function getDeadlineMs(listing) {
  return new Date(listing.collectBefore).getTime();
}

function isExpired(listing) {
  return getDeadlineMs(listing) <= Date.now();
}

function getStatus(listing) {
  if (isExpired(listing)) return "Expired";
  if (listing.claimed) return "Claimed";
  return "Available";
}

function isUrgent(listing) {
  if (getStatus(listing) !== "Available") return false;
  const diff = getDeadlineMs(listing) - Date.now();
  return diff > 0 && diff < 60 * 60 * 1000;
}

function formatDeadline(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

// Compact countdown like "1h 20m" (matches the friendly label requested).
function formatTimeLeft(deadlineMs) {
  const diff = deadlineMs - Date.now();
  const totalMinutes = Math.max(0, Math.round(Math.abs(diff) / 60000));
  let words;

  if (totalMinutes < 1) {
    words = "under 1m";
  } else if (totalMinutes < 60) {
    words = totalMinutes + "m";
  } else if (totalMinutes < 24 * 60) {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    words = hours + "h" + (minutes > 0 ? " " + minutes + "m" : "");
  } else {
    const days = Math.floor(totalMinutes / (24 * 60));
    const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
    words = days + "d" + (hours > 0 ? " " + hours + "h" : "");
  }

  return diff >= 0 ? "Expires in " + words : "Expired " + words + " ago";
}

/* ---------- 4. Auto-removal (works after refresh because timestamps are stored) ---------- */

function pruneListings(listings) {
  const now = Date.now();
  const kept = listings.filter(function (listing) {
    // Claimed cards: remove 5 minutes after claiming.
    if (listing.claimed && listing.claimedAt) {
      if (now - listing.claimedAt >= REMOVAL_DELAY_MS) return false;
    }

    // Expired cards: remove 5 minutes after the pickup deadline passes.
    const deadline = getDeadlineMs(listing);
    if (!Number.isNaN(deadline) && now - deadline >= REMOVAL_DELAY_MS) {
      return false;
    }

    return true;
  });

  return { listings: kept, changed: kept.length !== listings.length };
}

/* ---------- 5. Food emojis ---------- */

function getFoodEmoji(name) {
  const text = name.toLowerCase();
  const rules = [
    ["pizza", "🍕"],
    ["burger", "🍔"],
    ["sandwich", "🥪"],
    ["salad", "🥗"],
    ["rice", "🍚"],
    ["pulao", "🍛"],
    ["biryani", "🍛"],
    ["curry", "🍛"],
    ["dal", "🍲"],
    ["soup", "🍲"],
    ["noodle", "🍜"],
    ["pasta", "🍝"],
    ["bread", "🍞"],
    ["roti", "🫓"],
    ["chapati", "🫓"],
    ["cake", "🍰"],
    ["cookie", "🍪"],
    ["fruit", "🍎"],
    ["apple", "🍎"],
    ["banana", "🍌"],
    ["idli", "🍽️"],
    ["dosa", "🥞"],
    ["pancake", "🥞"],
    ["egg", "🥚"],
    ["chicken", "🍗"],
    ["fish", "🐟"]
  ];

  for (const rule of rules) {
    if (text.includes(rule[0])) return rule[1];
  }
  return "🍽️";
}

/* ---------- 6. Rendering ---------- */

function getMealsSavedTotal(listings) {
  const raw = localStorage.getItem(MEALS_SAVED_KEY);
  const stored = raw !== null ? Number(raw) : NaN;
  const claimedNow = listings.filter(function (item) { return item.claimed; }).length;

  // If we don't have a stored total yet, start from currently claimed listings.
  // We also never show less than the number of claimed cards currently visible.
  if (!Number.isFinite(stored) || stored < 0) {
    localStorage.setItem(MEALS_SAVED_KEY, String(claimedNow));
    return claimedNow;
  }
  if (stored < claimedNow) {
    localStorage.setItem(MEALS_SAVED_KEY, String(claimedNow));
    return claimedNow;
  }
  return stored;
}

function incrementMealsSaved() {
  const current = Number(localStorage.getItem(MEALS_SAVED_KEY) || "0");
  const next = (Number.isFinite(current) ? current : 0) + 1;
  localStorage.setItem(MEALS_SAVED_KEY, String(next));
  return next;
}

function renderListings() {
  const container = document.getElementById("listings");

  // Prune old claimed/expired cards first (so removal works after refresh too).
  let listings = loadListings();
  const pruneResult = pruneListings(listings);
  if (pruneResult.changed) {
    listings = pruneResult.listings;
    saveListings(listings);
  }

  // Meals saved is stored separately so it doesn't drop when claimed cards auto-remove.
  const savedCount = getMealsSavedTotal(listings);
  const counter = document.getElementById("meals-saved");
  if (counter) counter.textContent = String(savedCount);

  const searchInput = document.getElementById("search");
  const typeSelect = document.getElementById("filter-type");
  const searchText = searchInput ? searchInput.value.trim().toLowerCase() : "";
  const typeFilter = typeSelect ? typeSelect.value : "all";

  container.innerHTML = "";

  if (listings.length === 0) {
    container.innerHTML = '<p class="empty">No listings yet. Post some surplus food above! 🍲</p>';
    return;
  }

  // Active listings first (soonest deadline), then claimed, then expired.
  listings.sort(function (a, b) {
    const rank = { Available: 0, Claimed: 1, Expired: 2 };
    const diff = rank[getStatus(a)] - rank[getStatus(b)];
    if (diff !== 0) return diff;
    return getDeadlineMs(a) - getDeadlineMs(b);
  });

  const visibleListings = listings.filter(function (listing) {
    const matchesSearch = !searchText || listing.food.toLowerCase().includes(searchText);
    const foodType = listing.foodType || "veg";
    const matchesType = typeFilter === "all" || foodType === typeFilter;
    return matchesSearch && matchesType;
  });

  if (visibleListings.length === 0) {
    container.innerHTML = '<p class="empty">No listings match your search or filter. Try a different word? 🔎</p>';
    return;
  }

  for (const listing of visibleListings) {
    const status = getStatus(listing);
    const expired = status === "Expired";
    const claimed = status === "Claimed";
    const urgent = isUrgent(listing);
    const foodType = listing.foodType === "non-veg" ? "non-veg" : "veg";
    const foodTypeLabel = foodType === "non-veg" ? "Non-veg" : "Veg";
    const emoji = getFoodEmoji(listing.food);
    const timeLabel = formatTimeLeft(getDeadlineMs(listing));

    const card = document.createElement("article");
    card.className = "listing-card " + (foodType === "veg" ? "is-veg" : "is-nonveg");
    if (expired) card.classList.add("is-expired");
    if (claimed) card.classList.add("is-claimed");

    const buttonLabel = expired ? "Expired" : claimed ? "Claimed" : "Claim this food";
    const buttonDisabled = status !== "Available" ? "disabled" : "";

    // Pickup code area: shown for claimed listings that haven't been pickup-confirmed.
    // We show the code on the card so the claimer can still see it after a refresh
    // (there is no backend/login in this demo). The provider asks for it and types it in.
    let pickupHtml = "";
    if (claimed && listing.pickupCode && !listing.pickupConfirmed) {
      pickupHtml = `
        <div class="pickup-box">
          <p class="pickup-title">🤝 Pickup confirmation</p>
          <p class="pickup-hint"><span class="pickup-hint-label">Claimer's pickup code (show this at pickup):</span> <strong class="pickup-code-inline">${escapeHtml(listing.pickupCode)}</strong></p>
          <p class="pickup-hint small">Provider: enter the 4-digit code the claimer gives you.</p>
          <div class="pickup-row">
            <input type="text" inputmode="numeric" maxlength="4" class="pickup-input" data-code-input="${escapeHtml(listing.id)}" placeholder="4-digit code" aria-label="Enter pickup code">
            <button type="button" class="button button-pickup" data-pickup-id="${escapeHtml(listing.id)}">Confirm pickup</button>
          </div>
          <p class="pickup-error" id="pickup-error-${escapeHtml(listing.id)}" aria-live="polite"></p>
        </div>
      `;
    } else if (claimed && listing.pickupConfirmed) {
      pickupHtml = `
        <div class="pickup-box pickup-box-done">
          <p class="pickup-title">✅ Pickup confirmed. Enjoy the meal!</p>
        </div>
      `;
    }

    card.innerHTML = `
      <div class="card-top">
        <div class="card-head">
          <h3><span class="food-emoji" aria-hidden="true">${emoji}</span> ${escapeHtml(listing.food)}</h3>
          <span class="badge badge-${status.toLowerCase()}">${status}</span>
        </div>
        <p class="type-row">
          <span class="food-dot ${foodType === "veg" ? "dot-veg" : "dot-nonveg"}" aria-hidden="true"><span></span></span>
          <span class="type-label">${foodTypeLabel}</span>
        </p>
      </div>
      <p><strong>Quantity:</strong> ${escapeHtml(listing.quantity)}</p>
      <p><strong>Pickup:</strong> ${escapeHtml(listing.location)}</p>
      <p><strong>Collect before:</strong> ${escapeHtml(formatDeadline(listing.collectBefore))}</p>
      <p class="time-left ${urgent ? "is-urgent" : ""}">${urgent ? "⚠️ " : "⏳ "}${escapeHtml(timeLabel)}</p>
      ${pickupHtml}
      <button type="button" class="button card-action" data-claim-id="${escapeHtml(listing.id)}" ${buttonDisabled}>${buttonLabel}</button>
    `;

    container.appendChild(card);
  }
}

/* ---------- 7. Form submission + validation ---------- */

const form = document.getElementById("listing-form");

form.addEventListener("submit", function (event) {
  event.preventDefault();

  const food = document.getElementById("food").value.trim();
  const foodType = document.getElementById("food-type").value;
  const quantity = document.getElementById("quantity").value.trim();
  const location = document.getElementById("location").value.trim();
  const date = document.getElementById("collect-date").value;
  const time = document.getElementById("collect-time").value;

  if (!food || !quantity || !location || !date || !time) {
    showFeedback("Oops, a few details are missing. Please fill in every field so someone can find the food. 📝", "error");
    return;
  }

  const collectBefore = date + "T" + time;
  const deadline = new Date(collectBefore);
  if (Number.isNaN(deadline.getTime())) {
    showFeedback("Hmm, that date or time doesn't look right. Please check it and try again. 📅", "error");
    return;
  }
  if (deadline.getTime() <= Date.now()) {
    showFeedback("Oops, that time has already passed. Please pick a time a little later so someone can collect it. ⏰", "error");
    return;
  }

  const listing = {
    id: makeId(),
    food: food,
    foodType: foodType,
    quantity: quantity,
    location: location,
    collectBefore: collectBefore,
    claimed: false,
    claimedAt: null,
    pickupCode: null,
    pickupConfirmed: false
  };

  const listings = loadListings();
  listings.push(listing);
  saveListings(listings);

  form.reset();
  renderListings();
  showFeedback("Yum! \"" + food + "\" is posted and ready to be rescued. 🍽️", "success");
});

/* ---------- 8. Claim confirmation modal ---------- */

const confirmModal = document.getElementById("confirm-modal");
const confirmMessage = document.getElementById("confirm-message");
const confirmYesBtn = document.getElementById("confirm-yes");
const confirmCancelBtn = document.getElementById("confirm-cancel");
const confirmCloseBtn = document.getElementById("confirm-close");

function openConfirmModal(listing) {
  pendingClaimId = listing.id;
  confirmBusy = false;
  confirmYesBtn.disabled = false;
  confirmYesBtn.textContent = "Yes, claim it ✅";

  const emoji = getFoodEmoji(listing.food);
  confirmMessage.textContent =
    "Claim " + emoji + " " + listing.food + "? Pickup from " + listing.location +
    " before " + formatDeadline(listing.collectBefore) + ".";
  confirmModal.hidden = false;
  // Focus the main action so keyboard users land in a useful spot.
  confirmYesBtn.focus();
}

function closeConfirmModal() {
  confirmModal.hidden = true;
  pendingClaimId = null;
  confirmBusy = false;
  confirmYesBtn.disabled = false;
  confirmYesBtn.textContent = "Yes, claim it ✅";
}

function isConfirmOpen() {
  return confirmModal && !confirmModal.hidden;
}

confirmCancelBtn.addEventListener("click", closeConfirmModal);
confirmCloseBtn.addEventListener("click", closeConfirmModal);

// Clicking the dim backdrop (outside the dialog) closes the modal.
confirmModal.addEventListener("click", function (event) {
  if (event.target && event.target.dataset.closeModal === "true") {
    closeConfirmModal();
  }
});

/* ---------- 9. Celebration popup + confetti ---------- */

const celebration = document.getElementById("celebration");
const celebrationMessage = document.getElementById("celebration-message");
const pickupCodeEl = document.getElementById("pickup-code");
const celebrationCloseBtn = document.getElementById("celebration-close");

function launchConfetti() {
  // canvas-confetti is loaded from a CDN in index.html.
  if (typeof confetti !== "function") return;

  const defaults = { particleCount: 80, spread: 70, origin: { y: 0.7 } };
  confetti(Object.assign({}, defaults, { angle: 60, origin: { x: 0.2, y: 0.75 } }));
  confetti(Object.assign({}, defaults, { angle: 120, origin: { x: 0.8, y: 0.75 } }));
  confetti({ particleCount: 120, spread: 100, origin: { y: 0.65 }, colors: ["#2e7d52", "#7cdb9a", "#ffd166", "#ff8fa3"] });
}

function openCelebration(listing, code) {
  celebrationMessage.textContent = "\"" + listing.food + "\" is yours to collect from " + listing.location + ". You're helping reduce food waste!";
  pickupCodeEl.textContent = code;
  celebration.hidden = false;
  celebrationCloseBtn.focus();
  launchConfetti();
}

function closeCelebration() {
  celebration.hidden = true;
}

celebrationCloseBtn.addEventListener("click", closeCelebration);
celebration.addEventListener("click", function (event) {
  if (event.target && event.target.dataset.closeCelebration === "true") {
    closeCelebration();
  }
});

// Escape closes whichever dialog is open (and never claims food).
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape") {
    if (isConfirmOpen()) closeConfirmModal();
    if (celebration && !celebration.hidden) closeCelebration();
  }
});

/* ---------- 10. Confirming a claim (with re-check + pickup code) ---------- */

function generatePickupCode() {
  // A 4-digit code from 1000 to 9999.
  return String(Math.floor(1000 + Math.random() * 9000));
}

confirmYesBtn.addEventListener("click", function () {
  // Ignore extra clicks while we are processing.
  if (confirmBusy || !pendingClaimId) return;
  confirmBusy = true;
  confirmYesBtn.disabled = true;
  confirmYesBtn.textContent = "Claiming...";

  const listings = loadListings();
  const listing = listings.find(function (item) { return item.id === pendingClaimId; });

  // Re-check availability at the moment of confirmation (someone may be faster).
  if (!listing || listing.claimed || isExpired(listing)) {
    closeConfirmModal();
    renderListings();
    showFeedback("Oh no, someone was faster this time. That food is no longer available. 🏃", "error");
    return;
  }

  listing.claimed = true;
  listing.claimedAt = Date.now();
  listing.pickupCode = generatePickupCode();
  listing.pickupConfirmed = false;
  saveListings(listings);
  incrementMealsSaved();

  const claimedListing = listing;
  const code = listing.pickupCode;
  closeConfirmModal();
  renderListings();
  showFeedback("You claimed \"" + claimedListing.food + "\"! Check your pickup code below. 🌱", "success");
  openCelebration(claimedListing, code);
});

/* ---------- 11. Card actions: open confirm modal / verify pickup code ---------- */

const listingsContainer = document.getElementById("listings");

listingsContainer.addEventListener("click", function (event) {
  // A) Provider confirms pickup by entering the 4-digit code.
  const pickupBtn = event.target.closest("[data-pickup-id]");
  if (pickupBtn) {
    const listingId = pickupBtn.dataset.pickupId;
    const input = listingsContainer.querySelector('[data-code-input="' + CSS.escape(listingId) + '"]');
    const errorEl = document.getElementById("pickup-error-" + listingId);
    const entered = input ? input.value.trim() : "";

    const listings = loadListings();
    const listing = listings.find(function (item) { return item.id === listingId; });
    if (!listing || !listing.claimed) {
      renderListings();
      return;
    }

    if (!/^\d{4}$/.test(entered)) {
      if (errorEl) errorEl.textContent = "Please enter the 4-digit code from the claimer. 🔑";
      if (input) input.focus();
      return;
    }

    if (entered !== listing.pickupCode) {
      if (errorEl) errorEl.textContent = "Hmm, that code doesn't match. Double-check with the claimer and try again. 🔑";
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }

    listing.pickupConfirmed = true;
    saveListings(listings);
    renderListings();
    showFeedback("Pickup confirmed! Thanks for sharing food and kindness. 🤝", "success");
    return;
  }

  // B) Claim button opens the confirmation modal.
  const claimBtn = event.target.closest("[data-claim-id]");
  if (!claimBtn || claimBtn.disabled) return;

  const listings = loadListings();
  const listing = listings.find(function (item) { return item.id === claimBtn.dataset.claimId; });

  if (!listing || listing.claimed || isExpired(listing)) {
    renderListings();
    showFeedback("Oh no, someone was faster this time. That food is no longer available. 🏃", "error");
    return;
  }

  openConfirmModal(listing);
});

/* ---------- 12. Filters ---------- */

const searchInput = document.getElementById("search");
const typeFilterSelect = document.getElementById("filter-type");
if (searchInput) searchInput.addEventListener("input", renderListings);
if (typeFilterSelect) typeFilterSelect.addEventListener("change", renderListings);

/* ---------- 13. Light / dark mode (saved in localStorage) ---------- */

const themeToggle = document.getElementById("theme-toggle");

function applyTheme(theme) {
  const dark = theme === "dark";
  document.body.classList.toggle("dark", dark);
  if (themeToggle) {
    themeToggle.textContent = dark ? "☀️ Light mode" : "🌙 Dark mode";
    themeToggle.setAttribute("aria-pressed", String(dark));
    themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  // Default to light mode unless the user chose dark before.
  applyTheme(saved === "dark" ? "dark" : "light");
}

if (themeToggle) {
  themeToggle.addEventListener("click", function () {
    const next = document.body.classList.contains("dark") ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });
}

/* ---------- 14. Initial render + live updates ---------- */

initTheme();
renderListings();

// Re-render every 30 seconds so countdowns stay live and auto-removal happens on time.
setInterval(renderListings, 30 * 1000);
