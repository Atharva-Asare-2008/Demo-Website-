/* Save the Plate - script.js
   Handles: storage, views/nav, filters, search, rendering, claim modal,
   pickup code, celebration, theme, profile/history, and auto-archive. */

const STORAGE_KEY = "saveThePlate.listings";
const THEME_KEY = "saveThePlate.theme";
const MEALS_SAVED_KEY = "saveThePlate.mealsSavedTotal";
const REMOVAL_DELAY_MS = 5 * 60 * 1000; // 5 minutes after claimed/expired

let pendingClaimId = null;
let confirmBusy = false;
let activeFilter = "all"; // all | veg | non-veg | expiring | claimed

/* ---------- Storage ---------- */
function loadListings() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.warn("Could not read saved listings:", e);
    return [];
  }
}

function saveListings(listings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(listings));
}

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

/* ---------- Feedback banner ---------- */
function showFeedback(message, type) {
  const banner = document.getElementById("feedback");
  const icon = type === "error" ? "⚠️ " : "✅ ";
  banner.textContent = icon + message;
  banner.className = "feedback feedback-" + type;
  banner.hidden = false;
  banner.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function hideFeedback() {
  const banner = document.getElementById("feedback");
  if (banner) banner.hidden = true;
}

/* ---------- Time / status ---------- */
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
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatTimeLeft(deadlineMs) {
  const diff = deadlineMs - Date.now();
  const totalMinutes = Math.max(0, Math.round(Math.abs(diff) / 60000));
  let words;
  if (totalMinutes < 1) words = "under 1m";
  else if (totalMinutes < 60) words = totalMinutes + "m";
  else if (totalMinutes < 24 * 60) {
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

// Countdown like "4:32" for claimed-card auto-removal.
function formatDisappearCountdown(listing) {
  if (!listing.claimed || !listing.claimedAt) return "";
  const remaining = (listing.claimedAt + REMOVAL_DELAY_MS) - Date.now();
  if (remaining <= 0) return "Disappears any moment";
  const totalSeconds = Math.ceil(remaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return "Disappears in " + minutes + ":" + String(seconds).padStart(2, "0");
}

/* ---------- Archive (hide from browse, keep for history) ---------- */
function archiveOldListings(listings) {
  const now = Date.now();
  let changed = false;
  for (const listing of listings) {
    if (listing.archived) continue;
    // Claimed: archive 5 minutes after claimedAt (keep record for history).
    if (listing.claimed && listing.claimedAt && now - listing.claimedAt >= REMOVAL_DELAY_MS) {
      listing.archived = true;
      listing.archivedAt = now;
      listing.archivedReason = "claimed";
      changed = true;
    }
    // Expired: archive 5 minutes after deadline (keep record for history).
    const deadline = getDeadlineMs(listing);
    if (!listing.claimed && !Number.isNaN(deadline) && now - deadline >= REMOVAL_DELAY_MS) {
      listing.archived = true;
      listing.archivedAt = now;
      listing.archivedReason = "expired";
      changed = true;
    }
  }
  return changed;
}

/* ---------- Food emoji ---------- */
function getFoodEmoji(name) {
  const text = (name || "").toLowerCase();
  const rules = [
    ["pizza","🍕"],["burger","🍔"],["sandwich","🥪"],["wrap","🌯"],["salad","🥗"],
    ["rice","🍚"],["pulao","🍛"],["biryani","🍛"],["curry","🍛"],["dal","🍲"],
    ["soup","🍲"],["noodle","🍜"],["pasta","🍝"],["bread","🍞"],["roti","🫓"],
    ["chapati","🫓"],["cake","🍰"],["cookie","🍪"],["fruit","🍎"],["apple","🍎"],
    ["banana","🍌"],["idli","🍽️"],["dosa","🥞"],["pancake","🥞"],["egg","🥚"],
    ["chicken","🍗"],["fish","🐟"],["paneer","🧀"],["samosa","🥟"],["momo","🥟"]
  ];
  for (const rule of rules) {
    if (text.includes(rule[0])) return rule[1];
  }
  return "🍽️";
}

/* ---------- Meals saved counter ---------- */
function getMealsSavedTotal(listings) {
  const raw = localStorage.getItem(MEALS_SAVED_KEY);
  const stored = raw !== null ? Number(raw) : NaN;
  const claimedNow = listings.filter(function (item) { return item.claimed; }).length;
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
function resetMealsSavedCounter() {
  localStorage.setItem(MEALS_SAVED_KEY, "0");
}

/* ---------- Navigation (show/hide views, no reload) ---------- */
function showView(viewName) {
  const views = ["browse", "post", "profile"];
  for (const name of views) {
    const section = document.getElementById(name + "-view");
    const isActive = name === viewName;
    if (section) {
      section.hidden = !isActive;
      section.classList.toggle("is-active", isActive);
    }
  }
  // Highlight matching nav buttons (both top and bottom navs).
  document.querySelectorAll(".nav-btn[data-view]").forEach(function (btn) {
    const active = btn.dataset.view === viewName;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-current", active ? "page" : "false");
  });

  // Render the view we just opened.
  if (viewName === "profile") renderProfile();
  if (viewName === "browse") renderListings();
  // Scroll to top of page content for a clean transition.
  document.querySelector(".page").scrollIntoView({ block: "start", behavior: "smooth" });
}

document.querySelectorAll(".nav-btn[data-view]").forEach(function (btn) {
  btn.addEventListener("click", function () {
    showView(btn.dataset.view);
  });
});

/* ---------- Render listings (Browse) ---------- */
function renderListings() {
  const container = document.getElementById("listings");

  let listings = loadListings();
  if (archiveOldListings(listings)) {
    saveListings(listings);
  }

  // Meals saved counter (global, persists even if cards are archived).
  const savedCount = getMealsSavedTotal(listings);
  const counter = document.getElementById("meals-saved");
  if (counter) counter.textContent = String(savedCount);

  const searchInput = document.getElementById("search");
  const searchText = searchInput ? searchInput.value.trim().toLowerCase() : "";

  container.innerHTML = "";

  // Only non-archived listings appear in Browse.
  const browseListings = listings.filter(function (item) { return !item.archived; });

  if (browseListings.length === 0) {
    container.innerHTML = emptyStateHtml("Nothing's going to waste :D", "🌱", "Post some surplus food and it'll show up here.");
    return;
  }

  // Sort: available (soonest first), then claimed, then expired.
  browseListings.sort(function (a, b) {
    const rank = { Available: 0, Claimed: 1, Expired: 2 };
    const diff = rank[getStatus(a)] - rank[getStatus(b)];
    if (diff !== 0) return diff;
    return getDeadlineMs(a) - getDeadlineMs(b);
  });

  // Apply filter chip + search together.
  const visibleListings = browseListings.filter(function (listing) {
    const status = getStatus(listing);
    const foodType = listing.foodType === "non-veg" ? "non-veg" : "veg";
    const matchesSearch = !searchText || listing.food.toLowerCase().includes(searchText);

    let matchesFilter = true;
    if (activeFilter === "veg") matchesFilter = foodType === "veg";
    else if (activeFilter === "non-veg") matchesFilter = foodType === "non-veg";
    else if (activeFilter === "expiring") matchesFilter = status === "Available" && isUrgent(listing);
    else if (activeFilter === "claimed") matchesFilter = status === "Claimed";

    return matchesSearch && matchesFilter;
  });

  if (visibleListings.length === 0) {
    container.innerHTML = emptyStateHtml("No matches here, try another filter", "🔍", "You can clear the search or pick a different chip.");
    return;
  }

  for (const listing of visibleListings) {
    container.appendChild(buildListingCard(listing));
  }
}

function emptyStateHtml(title, emoji, subtitle) {
  return (
    '<div class="empty-state">' +
      '<div class="empty-emoji" aria-hidden="true">' + emoji + '</div>' +
      '<p class="empty-title">' + escapeHtml(title) + '</p>' +
      '<p class="empty-sub">' + escapeHtml(subtitle) + '</p>' +
    '</div>'
  );
}

function buildListingCard(listing) {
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

  // Claimed countdown (disappears in 4:32)
  let disappearHtml = "";
  if (claimed && listing.claimedAt) {
    disappearHtml = '<p class="disappear-note">🕒 ' + escapeHtml(formatDisappearCountdown(listing)) + '</p>';
  }

  // Pickup code area for claimed listings (claimer shows code; provider confirms it).
  let pickupHtml = "";
  if (claimed && listing.pickupCode && !listing.pickupConfirmed) {
    pickupHtml =
      '<div class="pickup-box">' +
        '<p class="pickup-title">🤝 Pickup confirmation</p>' +
        '<p class="pickup-hint"><span class="pickup-hint-label">Claimer\'s pickup code:</span> <strong class="pickup-code-inline">' + escapeHtml(listing.pickupCode) + '</strong></p>' +
        '<p class="pickup-hint small">Provider: enter the 4-digit code the claimer gives you.</p>' +
        '<div class="pickup-row">' +
          '<input type="text" inputmode="numeric" maxlength="4" class="pickup-input" data-code-input="' + escapeHtml(listing.id) + '" placeholder="4-digit code" aria-label="Enter pickup code">' +
          '<button type="button" class="button button-pickup" data-pickup-id="' + escapeHtml(listing.id) + '">Confirm pickup</button>' +
        '</div>' +
        '<p class="pickup-error" id="pickup-error-' + escapeHtml(listing.id) + '" aria-live="polite"></p>' +
      '</div>';
  } else if (claimed && listing.pickupConfirmed) {
    pickupHtml =
      '<div class="pickup-box pickup-box-done">' +
        '<p class="pickup-title">✅ Pickup confirmed. Enjoy the meal!</p>' +
      '</div>';
  }

  card.innerHTML =
    '<div class="card-top">' +
      '<div class="card-head">' +
        '<h3><span class="food-emoji" aria-hidden="true">' + emoji + '</span> ' + escapeHtml(listing.food) + '</h3>' +
        '<span class="badge badge-' + status.toLowerCase() + '">' + status + '</span>' +
      '</div>' +
      '<p class="type-row">' +
        '<span class="food-dot ' + (foodType === "veg" ? "dot-veg" : "dot-nonveg") + '" aria-hidden="true"><span></span></span>' +
        '<span class="type-label">' + foodTypeLabel + '</span>' +
      '</p>' +
    '</div>' +
    '<p><strong>Quantity:</strong> ' + escapeHtml(listing.quantity) + '</p>' +
    '<p><strong>Pickup:</strong> ' + escapeHtml(listing.location) + '</p>' +
    '<p><strong>Collect before:</strong> ' + escapeHtml(formatDeadline(listing.collectBefore)) + '</p>' +
    '<p class="time-left ' + (urgent ? "is-urgent" : "") + '">' + (urgent ? "⚠️ " : "⏳ ") + escapeHtml(timeLabel) + '</p>' +
    disappearHtml +
    pickupHtml +
    '<button type="button" class="button card-action" data-claim-id="' + escapeHtml(listing.id) + '" ' + buttonDisabled + '>' + buttonLabel + '</button>';

  return card;
}

/* ---------- Form: post listing ---------- */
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
    createdAt: Date.now(),
    claimed: false,
    claimedAt: null,
    pickupCode: null,
    pickupConfirmed: false,
    archived: false,
    archivedAt: null,
    archivedReason: null
  };

  const listings = loadListings();
  listings.push(listing);
  saveListings(listings);

  form.reset();
  renderListings();
  // Switch to Browse so the user can see their new listing.
  showView("browse");
  showFeedback("Yum! \"" + food + "\" is posted and ready to be rescued. 🍽️", "success");
});

/* ---------- Claim modal ---------- */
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
confirmModal.addEventListener("click", function (event) {
  if (event.target && event.target.dataset.closeModal === "true") closeConfirmModal();
});

/* ---------- Celebration ---------- */
const celebration = document.getElementById("celebration");
const celebrationMessage = document.getElementById("celebration-message");
const pickupCodeEl = document.getElementById("pickup-code");
const celebrationCloseBtn = document.getElementById("celebration-close");

function launchConfetti() {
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
function closeCelebration() { celebration.hidden = true; }

celebrationCloseBtn.addEventListener("click", closeCelebration);
celebration.addEventListener("click", function (event) {
  if (event.target && event.target.dataset.closeCelebration === "true") closeCelebration();
});

/* ---------- Clear history modal ---------- */
const clearModal = document.getElementById("clear-modal");
const clearHistoryBtn = document.getElementById("clear-history-btn");
const clearCloseBtn = document.getElementById("clear-close");
const clearCancelBtn = document.getElementById("clear-cancel");
const clearYesBtn = document.getElementById("clear-yes");

function openClearModal() { clearModal.hidden = false; clearYesBtn.focus(); }
function closeClearModal() { clearModal.hidden = true; }

if (clearHistoryBtn) clearHistoryBtn.addEventListener("click", openClearModal);
clearCloseBtn.addEventListener("click", closeClearModal);
clearCancelBtn.addEventListener("click", closeClearModal);
clearModal.addEventListener("click", function (event) {
  if (event.target && event.target.dataset.closeClear === "true") closeClearModal();
});

clearYesBtn.addEventListener("click", function () {
  // "Clear history" removes the saved listing records from this device.
  // We also reset the meals-saved counter since history is being cleared.
  saveListings([]);
  resetMealsSavedCounter();
  closeClearModal();
  renderListings();
  renderProfile();
  showFeedback("History cleared. A fresh start — your next saved meal will show up here. 🌟", "success");
});

// Escape closes whichever dialog is open (and never claims food).
document.addEventListener("keydown", function (event) {
  if (event.key === "Escape") {
    if (isConfirmOpen()) closeConfirmModal();
    if (celebration && !celebration.hidden) closeCelebration();
    if (clearModal && !clearModal.hidden) closeClearModal();
  }
});

/* ---------- Confirm claim (re-check + code + disable) ---------- */
function generatePickupCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

confirmYesBtn.addEventListener("click", function () {
  if (confirmBusy || !pendingClaimId) return;
  confirmBusy = true;
  confirmYesBtn.disabled = true;
  confirmYesBtn.textContent = "Claiming...";

  const listings = loadListings();
  const listing = listings.find(function (item) { return item.id === pendingClaimId; });

  // Re-check availability at the moment of confirmation.
  if (!listing || listing.claimed || isExpired(listing) || listing.archived) {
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
  renderProfile(); // keep profile stats in sync
  showFeedback("You claimed \"" + claimedListing.food + "\"! Check your pickup code below. 🌱", "success");
  openCelebration(claimedListing, code);
});

/* ---------- Card actions (claim / pickup confirm) ---------- */
const listingsContainer = document.getElementById("listings");

listingsContainer.addEventListener("click", function (event) {
  // Provider confirms pickup by entering the 4-digit code.
  const pickupBtn = event.target.closest("[data-pickup-id]");
  if (pickupBtn) {
    const listingId = pickupBtn.dataset.pickupId;
    const input = listingsContainer.querySelector('[data-code-input="' + CSS.escape(listingId) + '"]');
    const errorEl = document.getElementById("pickup-error-" + listingId);
    const entered = input ? input.value.trim() : "";

    const listings = loadListings();
    const listing = listings.find(function (item) { return item.id === listingId; });
    if (!listing || !listing.claimed) { renderListings(); return; }

    if (!/^\d{4}$/.test(entered)) {
      if (errorEl) errorEl.textContent = "Please enter the 4-digit code from the claimer. 🔑";
      if (input) input.focus();
      return;
    }
    if (entered !== listing.pickupCode) {
      if (errorEl) errorEl.textContent = "Hmm, that code doesn't match. Double-check with the claimer and try again. 🔑";
      if (input) { input.focus(); input.select(); }
      return;
    }

    listing.pickupConfirmed = true;
    saveListings(listings);
    renderListings();
    renderProfile();
    showFeedback("Pickup confirmed! Thanks for sharing food and kindness. 🤝", "success");
    return;
  }

  // Claim button opens the confirmation modal.
  const claimBtn = event.target.closest("[data-claim-id]");
  if (!claimBtn || claimBtn.disabled) return;

  const listings = loadListings();
  const listing = listings.find(function (item) { return item.id === claimBtn.dataset.claimId; });

  if (!listing || listing.claimed || isExpired(listing) || listing.archived) {
    renderListings();
    showFeedback("Oh no, someone was faster this time. That food is no longer available. 🏃", "error");
    return;
  }

  openConfirmModal(listing);
});

/* ---------- Filters (chips + search) ---------- */
const searchInput = document.getElementById("search");
if (searchInput) searchInput.addEventListener("input", renderListings);

document.querySelectorAll(".chip[data-filter]").forEach(function (chip) {
  chip.addEventListener("click", function () {
    activeFilter = chip.dataset.filter;
    document.querySelectorAll(".chip[data-filter]").forEach(function (c) {
      c.classList.toggle("is-active", c.dataset.filter === activeFilter);
    });
    renderListings();
  });
});

/* ---------- Profile ---------- */
function renderProfile() {
  const listings = loadListings();
  const mealsSaved = getMealsSavedTotal(listings);
  const postedCount = listings.length;

  const statMeals = document.getElementById("stat-meals-saved");
  const statPosted = document.getElementById("stat-posted");
  if (statMeals) statMeals.textContent = String(mealsSaved);
  if (statPosted) statPosted.textContent = String(postedCount);

  const postedContainer = document.getElementById("history-posted");
  const claimedContainer = document.getElementById("history-claimed");
  if (!postedContainer || !claimedContainer) return;

  // "Food I posted" = all listings (newest first). In this demo there is one
  // local user/device, so posted listings are the ones created here.
  const posted = listings.slice().sort(function (a, b) {
    return (b.createdAt || getDeadlineMs(b)) - (a.createdAt || getDeadlineMs(a));
  });

  // "Food I claimed" = listings the user claimed (newest first).
  const claimed = listings.filter(function (l) { return l.claimed; }).sort(function (a, b) {
    return (b.claimedAt || 0) - (a.claimedAt || 0);
  });

  postedContainer.innerHTML = posted.length === 0
    ? emptyStateHtml("No history yet, your first meal saved will show up here", "🌟", "Post some food and it will appear here.")
    : posted.map(function (l) { return historyItemHtml(l, "posted"); }).join("");

  claimedContainer.innerHTML = claimed.length === 0
    ? emptyStateHtml("No history yet, your first meal saved will show up here", "🌟", "Claim a listing and your good deed will land here.")
    : claimed.map(function (l) { return historyItemHtml(l, "claimed"); }).join("");
}

function historyItemHtml(listing, context) {
  const emoji = getFoodEmoji(listing.food);
  const foodType = listing.foodType === "non-veg" ? "non-veg" : "veg";
  const status = getHistoryStatus(listing, context);
  const badgeClass = status === "Picked up" ? "badge-picked" : status === "Claimed" ? "badge-claimed" : status === "Expired" ? "badge-expired" : "badge-available";
  const when = context === "claimed" && listing.claimedAt
    ? formatDateTime(listing.claimedAt)
    : formatDateTime(listing.createdAt || listing.collectBefore);

  return (
    '<div class="history-item">' +
      '<div class="history-emoji" aria-hidden="true">' + emoji + '</div>' +
      '<div class="history-main">' +
        '<p class="history-name">' + escapeHtml(listing.food) + '</p>' +
        '<p class="history-meta">' +
          '<span class="food-dot ' + (foodType === "veg" ? "dot-veg" : "dot-nonveg") + '" aria-hidden="true"><span></span></span>' +
          '<span>' + (foodType === "veg" ? "Veg" : "Non-veg") + '</span>' +
          '<span class="meta-sep">•</span>' +
          '<span>' + escapeHtml(when) + '</span>' +
        '</p>' +
      '</div>' +
      '<span class="badge ' + badgeClass + '">' + status + '</span>' +
    '</div>'
  );
}

function getHistoryStatus(listing, context) {
  if (listing.pickupConfirmed) return "Picked up";
  if (listing.claimed) return "Claimed";
  if (isExpired(listing)) return "Expired";
  return "Available";
}

/* ---------- Theme ---------- */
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
  applyTheme(saved === "dark" ? "dark" : "light");
}

if (themeToggle) {
  themeToggle.addEventListener("click", function () {
    const next = document.body.classList.contains("dark") ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });
}

/* ---------- Init + live refresh ---------- */
initTheme();
showView("browse");
renderListings();

// Re-render every 10s so "Disappears in 4:32" countdowns and expiry labels stay live.
setInterval(function () {
  const browseView = document.getElementById("browse-view");
  const profileView = document.getElementById("profile-view");
  const browseActive = browseView && !browseView.hidden;
  const profileActive = profileView && !profileView.hidden;

  if (browseActive) renderListings();
  if (profileActive) renderProfile();

  // Keep header counter + archive logic fresh even when on Post view.
  if (!browseActive) {
    const listings = loadListings();
    const changed = archiveOldListings(listings);
    if (changed) saveListings(listings);
    const counter = document.getElementById("meals-saved");
    if (counter) counter.textContent = String(getMealsSavedTotal(listings));
  }
}, 10 * 1000);
