
const SUPABASE_URL = "https://horiiomkrvjtmcaoinlj.supabase.co";
const SUPABASE_KEY = "sb_publishable_0beNsBeuCwfaVbk8jGDWZg_nNiicK0O";
const PRO_BEER_INSPECTOR_URL = "./data/pro-beer-inspector.json";
const PASS_STANDARD = 35;
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const els = {
  sort: document.getElementById("sort"),
  temp: document.getElementById("temp"),
  search: document.getElementById("search"),
  cards: document.getElementById("cards"),
  status: document.getElementById("status"),
  count: document.getElementById("count"),
  avgTemp: document.getElementById("avgTemp"),
  passRate: document.getElementById("passRate"),
  coldestPour: document.getElementById("coldestPour"),
  worstOffender: document.getElementById("worstOffender"),
  locate: document.getElementById("locate"),
  submit: document.getElementById("submit"),
  dialog: document.getElementById("dialog"),
  close: document.getElementById("close"),
  form: document.getElementById("form"),
  submissionFields: document.getElementById("submissionFields"),
  submissionSuccess: document.getElementById("submissionSuccess"),
  doneSubmission: document.getElementById("doneSubmission"),
  submitReading: document.getElementById("submitReading"),
  submitMessage: document.getElementById("submitMessage"),
  venueSearch: document.getElementById("venueSearch"),
  venueField: document.querySelector(".venue-field"),
  venueResults: document.getElementById("venueResults"),
  venueStatus: document.getElementById("venueStatus"),
  refreshVenues: document.getElementById("refreshVenues"),
  instagramSuggestions: document.getElementById("instagramSuggestions"),
  barName: document.getElementById("barName"),
  barAddress: document.getElementById("barAddress"),
  barCity: document.getElementById("barCity"),
  barState: document.getElementById("barState"),
  googlePlaceId: document.getElementById("googlePlaceId"),
  beerName: document.getElementById("beerName"),
  serveType: document.getElementById("serveType"),
  temperatureF: document.getElementById("temperatureF"),
  measuredAt: document.getElementById("measuredAt"),
  photo: document.getElementById("photo"),
  instagram: document.getElementById("instagram"),
  notes: document.getElementById("notes"),
  websiteField: document.getElementById("websiteField")
};

const map = L.map("map", { zoomControl: true }).setView([33.79, -118.31], 11);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap"
}).addTo(map);

let readings = [];
let filtered = [];
let markers = [];
let userPosition = null;
let userMarker = null;
let nearbyVenues = [];

// Small rescue directory for South Bay venues that are missing or poorly named
// in OpenStreetMap. Aliases make typo/partial matching work even when the map
// provider has no usable POI record for the business.
const CURATED_VENUES = [
  {
    name: "Trani's Dockside Station",
    aliases: ["tranis dockside", "trani dockside", "tranis dockside station", "dockside station"],
    street: "311 E 22nd St",
    city: "San Pedro",
    state: "CA",
    lat: 33.7270266,
    lng: -118.27410
  },
  {
    name: "J. Trani's Ristorante",
    aliases: ["j tranis", "j trani", "tranis ristorante", "trani ristorante", "tranis restaurant", "trani restaurant"],
    street: "584 W 9th St",
    city: "San Pedro",
    state: "CA"
  },
  {
    name: "The Majestic",
    aliases: ["tranis majestic", "trani majestic", "majestic trani", "majestic tranis"],
    street: "921 S Beacon St",
    city: "San Pedro",
    state: "CA"
  },
  {
    name: "DOGZ Bar and Grill",
    aliases: ["dogz", "dogs", "dawgz", "dogz bar", "dogz grill", "dogz bar and grill", "dogs bar and grill"],
    street: "5300 E 2nd St",
    city: "Long Beach",
    state: "CA"
  },
  {
    name: "Quinn's Pub & Grill",
    aliases: ["quinns", "quinn pub", "quinns pub", "quinns grill", "quinn pub and grill", "quinns pub and grill"],
    street: "200 Nieto Ave Ste A",
    city: "Long Beach",
    state: "CA"
  },
  {
    name: "Shannon's Bayshore",
    aliases: ["shannons bayshore", "shannon bayshore", "shannons bay shore", "shannon's bayshore saloon"],
    street: "5335 E 2nd St",
    city: "Long Beach",
    state: "CA"
  },
  {
    name: "Legends Restaurant & Sports Bar",
    aliases: ["legends", "legends sports bar", "legend sports bar"],
    street: "5236 E 2nd St",
    city: "Long Beach",
    state: "CA"
  }
];
let selectedVenue = null;
let venueSearchTimer = null;
let venueSearchRequest = 0;

function roundTemp(value) {
  return Math.round(Number(value));
}

function isValidCoordinate(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 &&
    lng >= -180 && lng <= 180;
}

function formatTemp(value) {
  return `${roundTemp(value)}°F`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return date.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function getStatus(temp) {
  const t = roundTemp(temp);
  if (t <= 30) {
    return { tier: "elite", label: "CERTIFIED ELITE COLDIE", mapLabel: "CERTIFIED ELITE COLDIES", icon: "🥶" };
  }
  if (t <= PASS_STANDARD) {
    return { tier: "pass", label: "CERTIFIED COLDIE", mapLabel: "CERTIFIED COLDIES", icon: "✅" };
  }
  if (t >= 40) {
    return { tier: "fail", variant: "soup", label: "FAIL - CERTIFIED SOUP", mapLabel: "FAIL - CERTIFIED SOUP", icon: "🔥" };
  }
  return { tier: "fail", variant: "sweatin", label: "FAIL - SWEATIN'", mapLabel: "FAIL - SWEATIN'", icon: "🥵" };
}

function displayJudgment(status, surface = "card") {
  const label = surface === "map" ? status.mapLabel : status.label;
  return `${label} ${status.icon}`;
}

function haversineMiles(a, b) {
  const toRad = x => x * Math.PI / 180;
  const R = 3958.8;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const q = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(q));
}

function markerColor(status) {
  // Must exactly match the legend: blue / green / red.
  if (status.tier === "elite") return "#0a7cff";
  if (status.tier === "pass") return "#32a85c";
  return "#d71920";
}

function makeMarkerIcon(status) {
  return L.divIcon({
    className: "custom-div-icon",
    html: `<div style="background:${markerColor(status)};width:18px;height:18px;border-radius:50%;border:3px solid white;box-shadow:0 2px 10px rgba(0,0,0,0.25)"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    popupAnchor: [0, -10]
  });
}

function markerZIndex(status) {
  // Keep cold wins visible when markers overlap: blue above green above red.
  if (status.tier === "elite") return 3000;
  if (status.tier === "pass") return 2000;
  return 1000;
}

function normalizeSourceHandle(value = "") {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

function readingSourceHtml(reading) {
  const sourceName = reading.sourceName || "";
  const sourceHandle = normalizeSourceHandle(reading.sourceHandle || "");
  if (!sourceName && !sourceHandle) return "";

  const label = sourceName && sourceHandle
    ? `${escapeHtml(sourceName)} · ${escapeHtml(sourceHandle)}`
    : escapeHtml(sourceName || sourceHandle);

  if (reading.sourceUrl) {
    return `<a href="${escapeHtml(reading.sourceUrl)}" target="_blank" rel="noopener">${label}</a>`;
  }
  return label;
}

async function loadProfessionalBeerInspectorReadings() {
  try {
    const response = await fetch(PRO_BEER_INSPECTOR_URL, { cache: "no-store" });
    if (!response.ok) return [];
    const payload = await response.json();
    const items = Array.isArray(payload) ? payload : (payload.readings || []);

    return items.map((row, index) => ({
      id: row.id || `pbi-${index}`,
      barId: row.barId || row.id || `pbi-${index}`,
      photoPath: "",
      photoUrl: row.photoUrl || "",
      bar: row.bar || row.name || "Unknown Bar",
      address: row.address || "",
      city: row.city || "",
      state: row.state || "CA",
      lat: Number(row.lat ?? row.latitude),
      lng: Number(row.lng ?? row.longitude),
      googlePlaceId: row.placeId || row.googlePlaceId || row.google_place_id || "",
      beer: row.beer || row.beer_name || "Unknown Beer",
      serveType: row.serveType || row.serve_type || "Draft",
      temp: roundTemp(row.temp ?? row.temperature_f),
      measuredAt: row.measuredAt || row.measured_at || new Date().toISOString(),
      notes: row.notes || "Imported from Cold Beer Tracker",
      source: row.source || "pro-beer-inspector",
      sourceName: row.sourceName || "Professional Beer Inspector",
      sourceHandle: row.sourceHandle || "",
      sourceUrl: row.sourceUrl || ""
    })).filter(item => isValidCoordinate(item.lat, item.lng) && Number.isFinite(item.temp));
  } catch (error) {
    console.warn("Could not load Professional Beer Inspector readings", error);
    return [];
  }
}

function syncMapLegendLabels() {
  const legend = document.querySelector(".legend");
  if (!legend) return;
  legend.innerHTML = `
    <span><i class="dot elite"></i> ≤30° Elite</span>
    <span><i class="dot pass"></i> 31–35° Coldie</span>
    <span><i class="dot fail"></i> 36–39° Sweatin’ 🥵</span>
    <span><i class="dot fail"></i> 40°+ Soup 🔥</span>
  `;
}

async function loadReadings() {
  els.status.textContent = "Loading live SBSC readings…";
  const { data, error } = await supabaseClient
    .from("readings")
    .select(`
      id,
      photo_path,
      submission_id,
      beer_name,
      serve_type,
      temperature_f,
      measured_at,
      notes,
      approved,
      bars!inner(
        id,
        name,
        address,
        city,
        state,
        latitude,
        longitude,
        google_place_id
      )
    `)
    .eq("approved", true)
    .order("measured_at", { ascending: false });

  const sbscReadings = error ? [] : (data || []).map(row => {
    const bar = row.bars || {};
    return {
      id: row.id,
      barId: String(bar.id || ""),
      photoPath: row.photo_path || "",
      photoUrl: "",
      bar: bar.name || "Unknown Bar",
      address: bar.address || "",
      city: bar.city || "",
      state: bar.state || "CA",
      lat: Number(bar.latitude),
      lng: Number(bar.longitude),
      googlePlaceId: bar.google_place_id || "",
      beer: row.beer_name || "Unknown Beer",
      serveType: row.serve_type || "Draft",
      temp: roundTemp(row.temperature_f),
      measuredAt: row.measured_at,
      notes: row.notes || "",
      source: "sbsc",
      sourceName: "South Bay Seeking Coldies",
      sourceHandle: "@SouthBayColdies",
      sourceUrl: "https://www.instagram.com/southbaycoldies/"
    };
  }).filter(item => isValidCoordinate(item.lat, item.lng) && Number.isFinite(item.temp));

  // Approved submission photos remain in the private evidence bucket. Public
  // visitors get short-lived signed URLs only for photo paths tied to approved
  // readings. The storage policy in V7.0 limits anonymous SELECT to approved
  // submission photos.
  await Promise.all(sbscReadings.map(async reading => {
    if (!reading.photoPath) return;
    try {
      const { data: signed } = await supabaseClient.storage
        .from("submission-photos")
        .createSignedUrl(reading.photoPath, 60 * 30);
      reading.photoUrl = signed?.signedUrl || "";
    } catch (error) {
      console.warn("Could not sign approved photo", reading.id, error);
    }
  }));

  const professionalReadings = await loadProfessionalBeerInspectorReadings();
  readings = [...sbscReadings, ...professionalReadings]
    .filter(item => isValidCoordinate(item.lat, item.lng) && Number.isFinite(item.temp));

  if (error && !readings.length) {
    console.error(error);
    els.status.textContent = "Could not load readings from the SBSC database.";
    els.cards.innerHTML = '<div class="empty">Database connection error. Check Supabase table permissions or query shape.</div>';
    updateStats([]);
    els.count.textContent = "0 results";
    return;
  }

  render();
}

function updateStats(sourceList) {
  if (!sourceList.length) {
    els.avgTemp.textContent = "--";
    els.passRate.textContent = "--";
    els.coldestPour.textContent = "--";
    els.worstOffender.textContent = "--";
    return;
  }

  const temps = sourceList.map(r => r.temp);
  const avg = Math.round(temps.reduce((sum, val) => sum + val, 0) / temps.length);
  const passes = sourceList.filter(r => r.temp <= PASS_STANDARD).length;
  const coldest = [...sourceList].sort((a, b) => a.temp - b.temp)[0];
  const warmest = [...sourceList].sort((a, b) => b.temp - a.temp)[0];

  els.avgTemp.textContent = formatTemp(avg);
  els.passRate.textContent = `${Math.round((passes / sourceList.length) * 100)}%`;
  els.coldestPour.textContent = `${formatTemp(coldest.temp)} · ${coldest.bar}`;
  els.worstOffender.textContent = `${formatTemp(warmest.temp)} · ${warmest.bar}`;
}

function currentList() {
  const resultType = els.temp.value;
  const searchTerm = (els.search.value || "").trim().toLowerCase();

  let list = readings
    .filter(r => {
      if (resultType === "coldies") return r.temp <= PASS_STANDARD;
      if (resultType === "fails") return r.temp > PASS_STANDARD;
      return true;
    })
    .filter(r => {
      if (!searchTerm) return true;
      const searchableText = [r.bar, r.city, r.state, r.address, r.beer, r.serveType]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchableText.includes(searchTerm);
    })
    .map(r => ({
      ...r,
      distance: userPosition ? haversineMiles(userPosition, r) : null,
      status: getStatus(r.temp)
    }));

  switch (els.sort.value) {
    case "nearest":
      if (userPosition) list.sort((a, b) => a.distance - b.distance);
      break;
    case "recent":
      list.sort((a, b) => new Date(b.measuredAt) - new Date(a.measuredAt));
      break;
    case "warmest":
      list.sort((a, b) => b.temp - a.temp);
      break;
    default:
      list.sort((a, b) => a.temp - b.temp);
  }

  return list;
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function normalizeVenueToken(value = "") {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[’']/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function sameVenue(a, b) {
  const aPlace = String(a.googlePlaceId || "").trim();
  const bPlace = String(b.googlePlaceId || "").trim();
  if (aPlace && bPlace) return aPlace === bPlace;

  const sameCity = normalizeVenueToken(a.city) === normalizeVenueToken(b.city);
  const sameState = normalizeVenueToken(a.state || "CA") === normalizeVenueToken(b.state || "CA");
  const sameName = normalizeVenueToken(a.bar) && normalizeVenueToken(a.bar) === normalizeVenueToken(b.bar);
  if (sameName && sameCity && sameState) return true;

  const aAddress = normalizeVenueToken(a.address);
  const bAddress = normalizeVenueToken(b.address);
  if (aAddress && bAddress && aAddress === bAddress && sameCity && sameState) return true;

  if (sameName && isValidCoordinate(a.lat, a.lng) && isValidCoordinate(b.lat, b.lng)) {
    return haversineMiles(a, b) <= 0.08;
  }

  return false;
}

function locationKey(reading) {
  if (reading.googlePlaceId) return `place:${reading.googlePlaceId}`;
  return `venue:${normalizeVenueToken(reading.bar)}|${normalizeVenueToken(reading.city)}|${normalizeVenueToken(reading.state || "CA")}`;
}

function allReadingsForLocation(reading) {
  return readings
    .filter(r => sameVenue(reading, r))
    .map(r => ({ ...r, status: getStatus(r.temp) }));
}

function locationPopupHtml(reading) {
  const history = allReadingsForLocation(reading)
    .sort((a, b) => a.temp - b.temp || new Date(b.measuredAt) - new Date(a.measuredAt));
  const best = history[0] || reading;
  const photos = [...history]
    .filter(r => r.photoUrl)
    .sort((a, b) => new Date(b.measuredAt) - new Date(a.measuredAt))
    .slice(0, 3);

  const gallery = photos.length ? `
    <div class="popup-gallery">
      ${photos.map(p => `<a href="${escapeHtml(p.photoUrl)}" target="_blank" rel="noopener"><img src="${escapeHtml(p.photoUrl)}" alt="Approved thermometer photo from ${escapeHtml(p.bar)}"></a>`).join("")}
    </div>` : `<div class="popup-photo-empty">No approved photos attached yet.</div>`;

  const historyRows = history.map((r, index) => {
    const source = readingSourceHtml(r);
    const timeText = r.source === "pro-beer-inspector"
      ? "Professional Beer Inspector reading"
      : escapeHtml(formatDate(r.measuredAt));
    return `
    <div class="popup-history-row ${index === 0 ? "best" : ""}">
      <div><strong>${formatTemp(r.temp)}</strong> · ${displayJudgment(r.status, "card")}</div>
      <div>${escapeHtml(r.serveType)} · ${escapeHtml(r.beer)}</div>
      <div>${timeText}${index === 0 ? " · BEST VERIFIED" : ""}</div>
      ${source ? `<div><strong>Source:</strong> ${source}</div>` : ""}
    </div>`;
  }).join("");

  return `
    <div class="popup-title">${escapeHtml(best.bar)}</div>
    <div>${escapeHtml(best.city)}, ${escapeHtml(best.state)}</div>
    <div class="popup-location-summary"><strong>Best verified:</strong> ${formatTemp(best.temp)} · ${displayJudgment(best.status, "map")}</div>
    <div class="popup-reading-count">${history.length} verified reading${history.length === 1 ? "" : "s"} on record</div>
    ${gallery}
    <div class="popup-history-title">Reading history</div>
    <div class="popup-history">${historyRows}</div>
  `;
}

function locationGroupsForMap(displayedReadings) {
  const groups = [];
  displayedReadings.forEach(reading => {
    let group = groups.find(g => sameVenue(g.representative, reading));
    if (!group) {
      group = { representative: reading, readings: [] };
      groups.push(group);
    }
    group.readings.push(reading);
  });
  return groups;
}

function render() {
  filtered = currentList();
  updateStats(readings);

  markers.forEach(marker => map.removeLayer(marker));
  markers = [];

  els.cards.innerHTML = "";

  if (!readings.length) {
    els.status.textContent = "Database connected. No approved readings yet.";
    els.cards.innerHTML = '<div class="empty">Add your first approved reading in Supabase and it will appear here automatically.</div>';
    els.count.textContent = "0 results";
    return;
  }

  if (!filtered.length) {
    els.status.textContent = "No verified readings match the current filters.";
    els.cards.innerHTML = '<div class="empty">Try changing the city or temperature filter.</div>';
    els.count.textContent = "0 results";
    return;
  }

  if (els.sort.value === "nearest" && !userPosition) {
    els.status.textContent = "Tap Use My Location to sort by distance.";
  } else {
    els.status.textContent = `Showing ${filtered.length} verified reading${filtered.length === 1 ? "" : "s"}.`;
  }

  // One marker per location. The dot is ranked by that location's BEST
  // approved reading, while every historical reading remains stored and shown.
  const mapLocations = locationGroupsForMap(filtered);
  const markerGroups = [];
  mapLocations.forEach(group => {
    const history = allReadingsForLocation(group.representative)
      .sort((a, b) => a.temp - b.temp || new Date(b.measuredAt) - new Date(a.measuredAt));
    const best = history[0] || group.representative;
    const marker = L.marker([best.lat, best.lng], {
      icon: makeMarkerIcon(best.status),
      zIndexOffset: markerZIndex(best.status)
    }).addTo(map);
    marker.bindPopup(locationPopupHtml(best), { maxWidth: 360, minWidth: 275 });
    markers.push(marker);
    markerGroups.push({ representative: best, marker });
  });

  filtered.forEach(reading => {
    const article = document.createElement("article");
    article.className = "card";
    article.innerHTML = `
      <div class="card-top">
        <div>
          <h3>${reading.bar}</h3>
          <div class="place-meta">${reading.city}, ${reading.state}</div>
          <div class="address-line">${reading.address}</div>
        </div>
        <div class="temp-chip ${reading.status.tier}">${formatTemp(reading.temp)}</div>
      </div>
      <div class="card-divider"></div>
      ${reading.photoUrl ? `<a class="reading-photo-link" href="${escapeHtml(reading.photoUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()"><img class="reading-photo-thumb" src="${escapeHtml(reading.photoUrl)}" alt="Approved thermometer photo"></a>` : ""}
      <div class="beer-line"><strong>Beer:</strong> ${escapeHtml(reading.beer)}</div>
      <div class="time-line"><strong>Served as:</strong> ${reading.serveType}</div>
      ${reading.source === "pro-beer-inspector" ? "" : `<div class="time-line"><strong>Measured:</strong> ${formatDate(reading.measuredAt)}</div>`}
      ${readingSourceHtml(reading) ? `<div class="time-line"><strong>Verified by:</strong> ${readingSourceHtml(reading)}</div>` : ""}
      ${reading.distance != null ? `<div class="time-line"><strong>Distance:</strong> ${reading.distance.toFixed(1)} mi</div>` : ""}
      <div class="status-line"><strong>SBSC standard:</strong> 35°F or below</div>
      <div class="judgment ${reading.status.tier === "fail" ? "fail" : "pass"}">${displayJudgment(reading.status, "card")}</div>
      ${reading.notes ? `<div class="time-line"><strong>Notes:</strong> ${reading.notes}</div>` : ""}
    `;
    article.addEventListener("click", () => {
      map.setView([reading.lat, reading.lng], 14);
      const markerGroup = markerGroups.find(group => sameVenue(group.representative, reading));
      if (markerGroup) markerGroup.marker.openPopup();
    });
    els.cards.appendChild(article);
  });

  els.count.textContent = `${filtered.length} result${filtered.length === 1 ? "" : "s"}`;
}

function useLocation() {
  if (!navigator.geolocation) {
    els.status.textContent = "Location services are not supported in this browser.";
    return;
  }
  els.locate.textContent = "Locating…";
  navigator.geolocation.getCurrentPosition(position => {
    userPosition = {
      lat: position.coords.latitude,
      lng: position.coords.longitude
    };
    if (userMarker) map.removeLayer(userMarker);
    userMarker = L.circleMarker([userPosition.lat, userPosition.lng], {
      radius: 8,
      color: "#083d9e",
      weight: 3,
      fillColor: "#ffffff",
      fillOpacity: 1
    }).addTo(map).bindPopup("You are here");
    map.setView([userPosition.lat, userPosition.lng], 12);
    els.locate.textContent = "Location On";
    els.sort.value = "nearest";
    render();
  }, () => {
    els.locate.textContent = "Use My Location";
    els.status.textContent = "Location access was denied.";
  });
}

function localDateTimeValue(date = new Date()) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function stateAbbreviation(value) {
  if (!value) return "CA";
  const cleaned = String(value).trim();
  if (/^california$/i.test(cleaned)) return "CA";
  if (/^[A-Za-z]{2}$/.test(cleaned)) return cleaned.toUpperCase();
  return cleaned;
}

function localityFromAddress(address = {}) {
  if (address.city === "Los Angeles" && address.suburb) return address.suburb;
  return address.city || address.town || address.village || address.municipality || address.suburb || address.county || "";
}

function milesBetween(lat1, lng1, lat2, lng2) {
  return haversineMiles({ lat: Number(lat1), lng: Number(lng1) }, { lat: Number(lat2), lng: Number(lng2) });
}


function normalizeVenueText(value = "") {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function canonicalVenueToken(token) {
  const aliases = {
    pizzeria: "pizza",
    pizzaria: "pizza",
    pizzas: "pizza",
    grille: "grill",
    tavern: "tavern",
    taproom: "tap",
    taprooms: "tap",
    brewery: "brew",
    brewing: "brew",
    brewhouse: "brew"
  };
  return aliases[token] || token;
}

function venueTokens(value = "") {
  const stop = new Set(["the", "a", "an", "of", "at", "and", "bar", "restaurant"]);
  return normalizeVenueText(value)
    .split(" ")
    .map(canonicalVenueToken)
    .filter(token => token.length > 1 && !stop.has(token));
}

function levenshteinDistance(a, b) {
  const s = String(a);
  const t = String(b);
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  let previous = Array.from({ length: t.length + 1 }, (_, i) => i);
  let current = new Array(t.length + 1);

  for (let i = 1; i <= s.length; i++) {
    current[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost
      );
    }
    [previous, current] = [current, previous];
  }
  return previous[t.length];
}

function stringSimilarity(a, b) {
  const aa = normalizeVenueText(a);
  const bb = normalizeVenueText(b);
  if (!aa && !bb) return 1;
  if (!aa || !bb) return 0;
  if (aa === bb) return 1;
  const longest = Math.max(aa.length, bb.length);
  return Math.max(0, 1 - (levenshteinDistance(aa, bb) / longest));
}

function venueNameScore(query, venueName) {
  const q = normalizeVenueText(query);
  const n = normalizeVenueText(venueName);
  if (!q || !n) return 0;

  if (q === n) return 100;
  if (n.startsWith(q) || q.startsWith(n)) return 96;
  if (n.includes(q) || q.includes(n)) return 92;

  const qTokens = venueTokens(q);
  const nTokens = venueTokens(n);
  if (!qTokens.length || !nTokens.length) {
    return Math.round(stringSimilarity(q, n) * 82);
  }

  const tokenScores = qTokens.map(qt => {
    let best = 0;
    nTokens.forEach(nt => {
      if (qt === nt) {
        best = 1;
      } else if (nt.startsWith(qt) || qt.startsWith(nt)) {
        best = Math.max(best, 0.94);
      } else {
        best = Math.max(best, stringSimilarity(qt, nt));
      }
    });
    return best;
  });

  const tokenAverage = tokenScores.reduce((sum, score) => sum + score, 0) / tokenScores.length;
  const whole = stringSimilarity(q, n);

  // Token similarity matters most for venue names because users often omit
  // words such as "The", "Station", "Pizzeria", etc.
  return Math.round(Math.max(tokenAverage * 90, whole * 84));
}

function curatedVenueMatches(query) {
  const q = normalizeVenueText(query);
  if (!q) return [];

  return CURATED_VENUES
    .map(venue => {
      const names = [venue.name, ...(venue.aliases || [])];
      const matchScore = Math.max(...names.map(name => venueNameScore(q, name)));
      return { ...venue, matchScore, curated: true };
    })
    .filter(venue => venue.matchScore >= 48)
    .sort((a, b) => b.matchScore - a.matchScore);
}

function knownSbscVenues() {
  const seen = new Set();
  return readings.map(r => {
    const key = `${normalizeVenueText(r.bar)}|${Number(r.lat).toFixed(5)}|${Number(r.lng).toFixed(5)}`;
    if (seen.has(key)) return null;
    seen.add(key);
    return {
      name: r.bar,
      lat: Number(r.lat),
      lng: Number(r.lng),
      street: r.address || "",
      city: r.city || "",
      state: r.state || "CA",
      distance: userPosition ? milesBetween(userPosition.lat, userPosition.lng, r.lat, r.lng) : NaN,
      sbscKnown: true
    };
  }).filter(Boolean);
}

function venueCandidatePool() {
  const seen = new Set();
  const pool = [];

  [...nearbyVenues, ...knownSbscVenues(), ...CURATED_VENUES].forEach(venue => {
    if (!venue || !venue.name) return;
    const hasCoords = Number.isFinite(Number(venue.lat)) && Number.isFinite(Number(venue.lng));
    const coordKey = hasCoords ? `${Number(venue.lat).toFixed(4)}|${Number(venue.lng).toFixed(4)}` : `${venue.street || ""}|${venue.city || ""}`;
    const key = `${normalizeVenueText(venue.name)}|${coordKey}`;
    if (seen.has(key)) return;
    seen.add(key);
    pool.push(venue);
  });

  return pool;
}

function fuzzyVenueMatches(query, limit = 8) {
  const q = normalizeVenueText(query);
  if (!q) return [];

  return venueCandidatePool()
    .map(venue => {
      const aliases = venue.aliases || [];
      const matchScore = Math.max(venueNameScore(q, venue.name), ...aliases.map(alias => venueNameScore(q, alias)));
      const hasCoords = Number.isFinite(Number(venue.lat)) && Number.isFinite(Number(venue.lng));
      const distance = Number.isFinite(venue.distance)
        ? venue.distance
        : (userPosition && hasCoords ? milesBetween(userPosition.lat, userPosition.lng, Number(venue.lat), Number(venue.lng)) : NaN);

      // Keep location as a tie-breaker, but name similarity is the main signal.
      const distanceBonus = Number.isFinite(distance)
        ? Math.max(0, 8 - Math.min(distance, 8))
        : 0;

      return { ...venue, distance, matchScore, rankScore: matchScore + distanceBonus };
    })
    .filter(venue => venue.matchScore >= 54)
    .sort((a, b) => b.rankScore - a.rankScore || (a.distance || 999) - (b.distance || 999))
    .slice(0, limit)
    .map((venue, index) => ({
      ...venue,
      matchHint: index === 0 && venue.matchScore < 100 ? "Best match" : ""
    }));
}

function uniqueSearchVariants(query) {
  const variants = [];
  const add = value => {
    const cleaned = String(value || "").trim();
    if (cleaned && !variants.some(v => normalizeVenueText(v) === normalizeVenueText(cleaned))) {
      variants.push(cleaned);
    }
  };

  add(query);

  // If our nearby data strongly suggests a correction, use that official name
  // for the external geocoder too.
  const bestLocal = fuzzyVenueMatches(query, 1)[0];
  if (bestLocal && bestLocal.matchScore >= 67) add(bestLocal.name);

  const tokens = venueTokens(query)
    .filter(token => token.length >= 4)
    .sort((a, b) => b.length - a.length);

  // A correctly spelled second word often rescues a misspelled first word:
  // "Trannis Dockside" -> also search "Dockside".
  if (tokens[0]) add(tokens[0]);
  if (tokens[1]) add(`${tokens[0]} ${tokens[1]}`);

  return variants.slice(0, 3);
}


function venueCoordinate(value) {
  if (value == null || String(value).trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function venueRankingTokens(value) {
  return String(value || "").normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/['’`]/g, "").replace(/&/g, " and ")
    .match(/[\p{L}\p{N}]+/gu) || [];
}

function venueRankTier(query, venue) {
  const q = venueRankingTokens(query).filter(word => !["in", "near"].includes(word));
  const address = venueRankingTokens([venue.providerMeta, venue.address, venue.street, venue.city, venue.state, venue.country].filter(Boolean).join(" "));
  const matches = (word, list, i) => list.some(t => t === word ||
    (i === q.length - 1 && word.length >= 3 && t.startsWith(word)));
  return Math.max(0, ...[venue.name, ...(venue.aliases || [])].map(name => {
    const n = venueRankingTokens(name);
    const inName = q.map((word, i) => matches(word, n, i));
    const significantName = q.some((word, i) => inName[i] &&
      !["the", "a", "an", "and", "of", "in", "at", "el", "la", "de"].includes(word));
    if (significantName && q.every((word, i) => inName[i] || matches(word, address, i))) return 3;
    return significantName ? 1 : 0;
  }));
}

function rankVenueCandidates(query, candidates) {
  const center = userPosition || { lat: 33.85, lng: -118.32 };
  return candidates.map((venue, index) => {
    const lat = venueCoordinate(venue.lat);
    const lng = venueCoordinate(venue.lng);
    const distance = Number.isFinite(venue.providerDistance) ? venue.providerDistance :
      (isValidCoordinate(lat, lng) ? milesBetween(center.lat, center.lng, lat, lng) : Infinity);
    return { venue, index, tier: venueRankTier(query, venue), distance };
  }).sort((a, b) => b.tier - a.tier ||
    (a.tier > 0 ? a.distance - b.distance : 0) ||
    a.index - b.index).map(item => item.venue);
}

async function googleVenueSuggestions(query) {
  const params = new URLSearchParams({ q: query });
  if (userPosition) {
    params.set("lat", String(userPosition.lat));
    params.set("lng", String(userPosition.lng));
  }
  const response = await fetch(`/api/places-autocomplete?${params.toString()}`);
  if (!response.ok) return [];
  const data = await response.json();
  return (data.suggestions || []).map(item => ({
    name: item.mainText || item.text || query,
    providerMeta: item.secondaryText || item.text || "Google Places",
    googlePlaceId: item.placeId,
    // Text Search results from our API already include coordinates. Preserve
    // them so selecting the venue does not need a second /api/place-details
    // round-trip just to lock the map point.
    lat: venueCoordinate(item.lat),
    lng: venueCoordinate(item.lng),
    street: item.street || "",
    address: item.address || "",
    city: item.city || "",
    state: item.state || "",
    country: item.country || "",
    distance: item.distanceFromUser && item.distanceMeters != null ? item.distanceMeters / 1609.344 : NaN,
    providerDistance: item.distanceMeters != null ? item.distanceMeters / 1609.344 : NaN,
    googleSuggestion: true,
    matchScore: 110
  }));
}

async function googlePlaceDetails(placeId) {
  if (!placeId) return null;
  const response = await fetch(`/api/place-details?id=${encodeURIComponent(placeId)}`);
  if (!response.ok) return null;
  const place = await response.json();
  const lat = venueCoordinate(place.lat);
  const lng = venueCoordinate(place.lng);
  if (!isValidCoordinate(lat, lng)) return null;
  return {
    name: place.name,
    street: place.address,
    city: place.city,
    state: place.state || "",
    country: place.country || "",
    lat, lng,
    googlePlaceId: place.placeId,
    providerMeta: place.formattedAddress || place.address || "Google Places",
    googlePlace: true
  };
}

function venueMeta(venue) {
  const bits = [];
  if (venue.matchHint) bits.push(`★ ${venue.matchHint}`);
  if (venue.providerMeta) bits.push(venue.providerMeta);
  if (Number.isFinite(venue.distance)) bits.push(`${venue.distance.toFixed(1)} mi`);
  if (!venue.providerMeta && venue.street) bits.push(venue.street);
  if (!venue.providerMeta && venue.city) bits.push(venue.city);
  return bits.join(" · ") || "Nearby";
}

function closeVenueResults() {
  els.venueResults.innerHTML = "";
  els.venueResults.classList.remove("open");
  els.venueSearch.setAttribute("aria-expanded", "false");
}

function setVenueSelectionUI(isSelected) {
  if (els.venueField) els.venueField.classList.toggle("has-selection", isSelected);
}

function renderVenueResults(list) {
  if (selectedVenue) {
    closeVenueResults();
    return;
  }

  els.venueResults.innerHTML = "";
  // Keep the suggestion list independently scrollable on iPhone/Safari.
  Object.assign(els.venueResults.style, {
    maxHeight: "42vh",
    overflowY: "auto",
    overscrollBehavior: "contain",
    touchAction: "pan-y",
    WebkitOverflowScrolling: "touch"
  });
  if (!list.length) {
    els.venueResults.innerHTML = '<div class="venue-empty">No close match yet. Keep typing — we’ll keep looking.</div>';
    els.venueResults.classList.add("open");
    els.venueSearch.setAttribute("aria-expanded", "true");
    return;
  }

  list.slice(0, 10).forEach(venue => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "venue-option";
    button.setAttribute("role", "option");
    const meta = venue.useCurrentLocation
      ? "📍 Use this name at my current location"
      : venueMeta(venue);
    button.innerHTML = `<span class="venue-option-name">${escapeHtml(venue.name)}</span><span class="venue-option-meta">${escapeHtml(meta)}</span>`;
    // Mobile-safe tap handling: touching a row must NOT immediately select it.
    // Let vertical finger movement scroll the results; select only when the
    // pointer is released without a meaningful drag.
    let pointerStart = null;
    let pointerMoved = false;

    button.addEventListener("pointerdown", event => {
      pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
      pointerMoved = false;
    });

    button.addEventListener("pointermove", event => {
      if (!pointerStart || event.pointerId !== pointerStart.id) return;
      const dx = event.clientX - pointerStart.x;
      const dy = event.clientY - pointerStart.y;
      if (Math.hypot(dx, dy) > 10) pointerMoved = true;
    });

    button.addEventListener("pointercancel", () => {
      pointerStart = null;
      pointerMoved = false;
    });

    button.addEventListener("pointerup", event => {
      if (!pointerStart || event.pointerId !== pointerStart.id) return;
      const shouldChoose = !pointerMoved;
      pointerStart = null;
      pointerMoved = false;
      if (!shouldChoose) return;
      event.preventDefault();
      chooseVenue(venue);
    });

    // Keyboard accessibility without creating a second touch selection path.
    button.addEventListener("click", event => {
      if (event.detail !== 0) {
        event.preventDefault();
        return;
      }
      chooseVenue(venue);
    });

    els.venueResults.appendChild(button);
  });
  els.venueResults.classList.add("open");
  els.venueSearch.setAttribute("aria-expanded", "true");
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

async function reverseVenue(lat, lng, fallback = {}) {
  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      lat: String(lat),
      lon: String(lng),
      zoom: "18",
      addressdetails: "1"
    });
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`);
    if (!response.ok) throw new Error("Reverse geocoder unavailable");
    const data = await response.json();
    const address = data.address || {};
    const street = [address.house_number, address.road || address.pedestrian || address.footway].filter(Boolean).join(" ");
    return {
      address: street || fallback.street || data.display_name || fallback.address || "Location selected",
      city: localityFromAddress(address) || fallback.city || "",
      state: address.state ? stateAbbreviation(address.state) : (fallback.state || ""),
      country: address.country || fallback.country || ""
    };
  } catch (error) {
    return {
      address: fallback.street || fallback.address || "Location selected",
      city: fallback.city || "",
      state: fallback.state || "",
      country: fallback.country || ""
    };
  }
}

async function geocodeVenueAddress(venue) {
  const parts = [venue.street, venue.city, venue.state, venue.country].filter(Boolean);
  if (!venue.street || !venue.city) return venue;

  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      q: parts.join(", "),
      limit: "1",
      addressdetails: "1"
    });
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
    if (!response.ok) throw new Error("Address lookup unavailable");
    const data = await response.json();
    const row = data && data[0];
    const lat = Number(row?.lat);
    const lng = Number(row?.lon);
    if (!isValidCoordinate(lat, lng)) throw new Error("Address lookup returned invalid coordinates");
    return { ...venue, lat, lng };
  } catch (error) {
    return venue;
  }
}

async function chooseVenue(venue) {
  // Lock the choice immediately so a slower autocomplete request cannot reopen
  // stale suggestions after the user has already picked the right venue.
  const selectionRequest = ++venueSearchRequest;
  clearTimeout(venueSearchTimer);

  let resolvedVenue = { ...venue };

  if (resolvedVenue.googlePlaceId && !isValidCoordinate(venueCoordinate(resolvedVenue.lat), venueCoordinate(resolvedVenue.lng))) {
    const googleDetails = await googlePlaceDetails(resolvedVenue.googlePlaceId).catch(() => null);
    if (selectionRequest !== venueSearchRequest) return;
    if (googleDetails) resolvedVenue = { ...resolvedVenue, ...googleDetails };
  }

  const hasCoords = isValidCoordinate(venueCoordinate(resolvedVenue.lat), venueCoordinate(resolvedVenue.lng));
  if (!hasCoords && resolvedVenue.street && resolvedVenue.city) {
    resolvedVenue = await geocodeVenueAddress(resolvedVenue);
    if (selectionRequest !== venueSearchRequest) return;
  }

  // If a curated venue still cannot be geocoded, use live GPS only when the
  // user is physically there; otherwise don't silently invent a map point.
  const resolvedHasCoords = isValidCoordinate(venueCoordinate(resolvedVenue.lat), venueCoordinate(resolvedVenue.lng));
  if (!resolvedHasCoords) {
    if (userPosition && venue.useCurrentLocation) {
      resolvedVenue.lat = userPosition.lat;
      resolvedVenue.lng = userPosition.lng;
    } else {
      showSubmitMessage("I found the venue name, but couldn't lock its map point. Try Nearby or use your current location.");
      return;
    }
  }

  selectedVenue = { ...resolvedVenue };
  els.venueSearch.value = resolvedVenue.name;
  setVenueSelectionUI(true);
  closeVenueResults();
  els.venueSearch.blur();

  els.venueStatus.textContent = "Confirming venue address…";
  els.venueStatus.classList.remove("selected");

  const details = resolvedVenue.googlePlaceId && resolvedVenue.city && resolvedVenue.address
    ? { address: resolvedVenue.address, city: resolvedVenue.city, state: resolvedVenue.state || "", country: resolvedVenue.country || "" }
    : await reverseVenue(resolvedVenue.lat, resolvedVenue.lng, resolvedVenue);
  if (selectionRequest !== venueSearchRequest) return;
  selectedVenue = { ...resolvedVenue, ...details };

  els.venueSearch.value = selectedVenue.name;
  els.barName.value = selectedVenue.name;
  els.barAddress.value = selectedVenue.address;
  els.barCity.value = selectedVenue.city || "";
  els.barState.value = selectedVenue.state || "";
  if (els.googlePlaceId) els.googlePlaceId.value = selectedVenue.googlePlaceId || "";
  closeVenueResults();
  els.venueStatus.textContent = "";
  els.venueStatus.classList.add("selected");
  setVenueSelectionUI(true);
}

async function fetchNearbyVenues(lat, lng) {
  const query = `[out:json][timeout:18];(node["amenity"~"^(bar|pub|restaurant|biergarten|cafe|nightclub)$"](around:4000,${lat},${lng});way["amenity"~"^(bar|pub|restaurant|biergarten|cafe|nightclub)$"](around:4000,${lat},${lng});relation["amenity"~"^(bar|pub|restaurant|biergarten|cafe|nightclub)$"](around:4000,${lat},${lng}););out center 80;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error("Nearby venue search is temporarily unavailable.");
  const data = await response.json();

  const seen = new Set();
  nearbyVenues = (data.elements || []).map(item => {
    const tags = item.tags || {};
    const vlat = Number(item.lat ?? item.center?.lat);
    const vlng = Number(item.lon ?? item.center?.lon);
    const name = String(tags.name || "").trim();
    if (!name || !Number.isFinite(vlat) || !Number.isFinite(vlng)) return null;
    const key = `${name.toLowerCase()}|${vlat.toFixed(4)}|${vlng.toFixed(4)}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
    return {
      name,
      lat: vlat,
      lng: vlng,
      street,
      city: tags["addr:city"] || "",
      state: tags["addr:state"] || "",
      distance: milesBetween(lat, lng, vlat, vlng)
    };
  }).filter(Boolean).sort((a,b) => a.distance - b.distance);

  return nearbyVenues;
}

async function searchVenueByName(term, requestId) {
  const query = term.trim();
  if (query.length < 2 || requestId !== venueSearchRequest || selectedVenue) return;

  // First answer instantly from nearby OSM venues + venues SBSC already knows.
  // This is typo-tolerant: "trannis", "sardinee", "nikos pizza", etc.
  const localMatches = fuzzyVenueMatches(query, 8);
  const curatedMatches = curatedVenueMatches(query);
  const instantMatches = [];
  const instantSeen = new Set();
  [...curatedMatches, ...localMatches].forEach(v => {
    const key = `${normalizeVenueText(v.name)}|${v.street || ""}|${v.city || ""}`;
    if (instantSeen.has(key)) return;
    instantSeen.add(key);
    instantMatches.push(v);
  });
  instantMatches.slice(0, 8).forEach((venue, index) => {
    if (index === 0 && venue.matchScore < 100) venue.matchHint = "Best match";
  });
  if (instantMatches.length && requestId === venueSearchRequest && !selectedVenue) renderVenueResults(rankVenueCandidates(query, instantMatches).slice(0, 8));

  // V7: Google Places is the primary venue directory. If the server-side key
  // is configured, use Google's predictions and skip the unreliable free POI
  // lookup. The existing curated/OSM system remains as an automatic fallback.
  try {
    const googleMatches = await googleVenueSuggestions(query);
    if (requestId !== venueSearchRequest || selectedVenue) return;
    if (googleMatches.length) {
      const combinedGoogle = [];
      const seenGoogle = new Set();
      [...googleMatches, ...curatedMatches, ...localMatches].forEach(v => {
        const key = v.googlePlaceId || `${normalizeVenueText(v.name)}|${v.street || ""}|${v.city || ""}`;
        if (seenGoogle.has(key)) return;
        seenGoogle.add(key);
        combinedGoogle.push(v);
      });
      renderVenueResults(rankVenueCandidates(query, combinedGoogle).slice(0, 10));
      return;
    }
  } catch (googleError) {
    console.warn("Google Places unavailable; using fallback venue search.", googleError);
  }

  try {
    const variants = uniqueSearchVariants(query);
    const seen = new Set();
    const remoteResults = [];

    // Keep this deliberately small so we don't hammer the public geocoder.
    for (const variant of variants) {
      const searches = [variant];

      for (const q of searches) {
        const params = new URLSearchParams({
          format: "jsonv2",
          q,
          limit: "8",
          addressdetails: "1"
        });

        const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
        if (!response.ok) continue;
        const data = await response.json();
        if (requestId !== venueSearchRequest || selectedVenue) return;

        data.forEach(row => {
          const a = row.address || {};
          const lat = Number(row.lat);
          const lng = Number(row.lon);
          if (!isValidCoordinate(lat, lng)) return;

          const name = row.name || row.display_name.split(",")[0];
          if (!name) return;

          const matchScore = venueNameScore(query, name);
          // External results can still be useful when only one token survived
          // the typo, but don't show unrelated map clutter.
          if (matchScore < 42 && !normalizeVenueText(name).includes(normalizeVenueText(variant))) return;

          const key = `${normalizeVenueText(name)}|${lat.toFixed(5)}|${lng.toFixed(5)}`;
          if (seen.has(key)) return;
          seen.add(key);

          const distance = userPosition
            ? milesBetween(userPosition.lat, userPosition.lng, lat, lng)
            : NaN;

          remoteResults.push({
            name,
            lat,
            lng,
            street: [a.house_number, a.road].filter(Boolean).join(" "),
            city: localityFromAddress(a),
            state: a.state ? stateAbbreviation(a.state) : "",
            country: a.country || "",
            distance,
            matchScore
          });
        });

        if (remoteResults.length >= 6) break;
      }
      if (remoteResults.length >= 6) break;
    }

    const combined = [];
    const combinedKeys = new Set();

    [...curatedMatches, ...localMatches, ...remoteResults].forEach(v => {
      const hasCoords = Number.isFinite(Number(v.lat)) && Number.isFinite(Number(v.lng));
      const key = hasCoords
        ? `${normalizeVenueText(v.name)}|${Number(v.lat).toFixed(5)}|${Number(v.lng).toFixed(5)}`
        : `${normalizeVenueText(v.name)}|${v.street || ""}|${v.city || ""}`;
      if (combinedKeys.has(key)) return;
      combinedKeys.add(key);

      const matchScore = Number.isFinite(v.matchScore) ? v.matchScore : venueNameScore(query, v.name);
      const distance = Number.isFinite(v.distance)
        ? v.distance
        : (userPosition && hasCoords ? milesBetween(userPosition.lat, userPosition.lng, Number(v.lat), Number(v.lng)) : NaN);

      combined.push({
        ...v,
        matchScore,
        distance,
        rankScore: matchScore + (Number.isFinite(distance) ? Math.max(0, 8 - Math.min(distance, 8)) : 0)
      });
    });

    combined.sort((a, b) =>
      b.rankScore - a.rankScore ||
      (Number.isFinite(a.distance) ? a.distance : 9999) -
      (Number.isFinite(b.distance) ? b.distance : 9999)
    );

    combined.slice(0, 8).forEach((venue, index) => {
      if (index === 0 && venue.matchScore < 100) venue.matchHint = "Best match";
    });

    const results = rankVenueCandidates(query, combined).slice(0, 8);

    // Last resort: the submission form is intended to be used at the venue.
    // If map data cannot identify the business, let the user keep the typed
    // name but anchor it to their live GPS position.
    if (userPosition) {
      results.push({
        name: query,
        lat: userPosition.lat,
        lng: userPosition.lng,
        street: "",
        city: "",
        state: "CA",
        distance: 0,
        useCurrentLocation: true
      });
    }

    if (requestId !== venueSearchRequest || selectedVenue) return;
    renderVenueResults(results);
  } catch (error) {
    const fallback = [...localMatches];

    if (userPosition) {
      fallback.push({
        name: query,
        lat: userPosition.lat,
        lng: userPosition.lng,
        street: "",
        city: "",
        state: "CA",
        distance: 0,
        useCurrentLocation: true
      });
    }

    if (requestId !== venueSearchRequest || selectedVenue) return;
    renderVenueResults(fallback);
  }
}

async function startVenueLookup() {
  const lookupRequest = ++venueSearchRequest;
  if (!navigator.geolocation) {
    els.venueStatus.textContent = "Location is unavailable. Start typing the venue name.";
    els.venueSearch.placeholder = "Type a bar or restaurant";
    return;
  }

  els.refreshVenues.disabled = true;
  els.refreshVenues.textContent = "Locating…";
  els.venueStatus.textContent = "Finding bars and restaurants near you…";

  navigator.geolocation.getCurrentPosition(async position => {
    userPosition = { lat: position.coords.latitude, lng: position.coords.longitude };
    const typed = els.venueSearch.value.trim();
    if (!selectedVenue && typed.length >= 2) {
      const requestId = ++venueSearchRequest;
      clearTimeout(venueSearchTimer);
      searchVenueByName(typed, requestId);
    }
    try {
      const venues = await fetchNearbyVenues(userPosition.lat, userPosition.lng);
      els.venueSearch.placeholder = "Search nearby bars & restaurants";
      els.venueStatus.textContent = venues.length ? "Tap the right place below." : "No nearby places found. Start typing the venue name.";
      if (lookupRequest === venueSearchRequest && !selectedVenue && !els.venueSearch.value.trim()) {
        renderVenueResults(venues);
      }
    } catch (error) {
      els.venueStatus.textContent = "Nearby search had trouble loading. Start typing the venue name.";
      els.venueSearch.placeholder = "Type a bar or restaurant";
    } finally {
      els.refreshVenues.disabled = false;
      els.refreshVenues.textContent = "Nearby";
    }
  }, () => {
    els.venueStatus.textContent = "Location access was denied. Start typing the venue name.";
    els.venueSearch.placeholder = "Type a bar or restaurant";
    els.refreshVenues.disabled = false;
    els.refreshVenues.textContent = "Nearby";
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
}

function loadInstagramSuggestions() {
  let handles = [];
  try { handles = JSON.parse(localStorage.getItem("sbscInstagramHandles") || "[]"); } catch (_) {}
  els.instagramSuggestions.innerHTML = "";
  handles.slice(0, 12).forEach(handle => {
    const option = document.createElement("option");
    option.value = handle;
    els.instagramSuggestions.appendChild(option);
  });
}

function rememberInstagramHandle(handle) {
  if (!handle) return;
  let handles = [];
  try { handles = JSON.parse(localStorage.getItem("sbscInstagramHandles") || "[]"); } catch (_) {}
  handles = [handle, ...handles.filter(item => item.toLowerCase() !== handle.toLowerCase())].slice(0, 12);
  localStorage.setItem("sbscInstagramHandles", JSON.stringify(handles));
  loadInstagramSuggestions();
}

function resetSubmissionForm() {
  els.form.reset();
  selectedVenue = null;
  nearbyVenues = [];
  els.barState.value = "CA";
  if (els.googlePlaceId) els.googlePlaceId.value = "";
  els.measuredAt.value = localDateTimeValue();
  venueSearchRequest += 1;
  clearTimeout(venueSearchTimer);
  els.venueSearch.value = "";
  els.venueSearch.placeholder = "Search nearby bars & restaurants";
  closeVenueResults();
  setVenueSelectionUI(false);
  els.venueStatus.textContent = "";
  els.venueStatus.classList.remove("selected");
  loadInstagramSuggestions();
  els.submissionFields.hidden = false;
  els.submissionSuccess.hidden = true;
  els.submitMessage.className = "submit-message";
  els.submitMessage.textContent = "";
  els.submitReading.disabled = false;
  els.submitReading.textContent = "Submit for Verification";
}

function showSubmitMessage(message, type = "error") {
  els.submitMessage.textContent = message;
  els.submitMessage.className = `submit-message ${type}`;
}

function safeFileExtension(file) {
  const byType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif"
  };
  if (byType[file.type]) return byType[file.type];
  const match = file.name.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  return match ? match[1] : "jpg";
}

function makeSubmissionId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

async function submitColdie(event) {
  event.preventDefault();

  // Simple bot trap. Humans never see this field.
  if (els.websiteField.value) return;

  if (!els.form.reportValidity()) return;

  // Google/venue selection is preferred, but it is NOT required.
  // A legitimate reading must still be submittable when a venue is missing
  // from search or mobile selection fails. Admin can resolve the location.
  const typedVenueName = els.venueSearch.value.trim();
  if (!typedVenueName) {
    showSubmitMessage("Enter the bar or restaurant name.");
    els.venueSearch.focus();
    return;
  }

  const hasSelectedVenue = Boolean(selectedVenue);
  const venueLat = hasSelectedVenue ? Number(selectedVenue.lat) : null;
  const venueLng = hasSelectedVenue ? Number(selectedVenue.lng) : null;

  if (hasSelectedVenue && !isValidCoordinate(venueLat, venueLng)) {
    showSubmitMessage("That selected venue is missing a valid map location. Try selecting it again, or edit the venue name to submit it for admin review.");
    els.venueSearch.focus();
    return;
  }

  const photo = els.photo.files && els.photo.files[0];
  if (!photo) {
    showSubmitMessage("Please add a thermometer photo.");
    return;
  }
  if (!photo.type.startsWith("image/")) {
    showSubmitMessage("The evidence file must be an image.");
    return;
  }
  if (photo.size > 10 * 1024 * 1024) {
    showSubmitMessage("That photo is over 10 MB. Please choose a smaller image.");
    return;
  }

  const temp = Number(els.temperatureF.value);
  if (!Number.isInteger(temp) || temp < 20 || temp > 80) {
    showSubmitMessage("Enter the thermometer reading as a whole number from 20°F to 80°F.");
    return;
  }

  const measuredDate = new Date(els.measuredAt.value);
  if (Number.isNaN(measuredDate.getTime())) {
    showSubmitMessage("Please enter when the beer was measured.");
    return;
  }
  if (measuredDate.getTime() > Date.now() + 5 * 60 * 1000) {
    showSubmitMessage("The measurement time cannot be in the future.");
    return;
  }

  els.submitReading.disabled = true;
  els.submitReading.textContent = "Uploading…";
  showSubmitMessage("Uploading thermometer photo…", "info");

  const submissionId = makeSubmissionId();
  const ext = safeFileExtension(photo);
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const photoPath = `${now.getFullYear()}/${month}/${submissionId}.${ext}`;

  const { error: uploadError } = await supabaseClient.storage
    .from("submission-photos")
    .upload(photoPath, photo, {
      cacheControl: "3600",
      upsert: false,
      contentType: photo.type || undefined
    });

  if (uploadError) {
    console.error("Submission photo upload failed:", uploadError);
    els.submitReading.disabled = false;
    els.submitReading.textContent = "Submit for Verification";
    const detail = uploadError.message || uploadError.error || uploadError.statusCode || "Unknown Supabase Storage error";
    showSubmitMessage(`Upload failed: ${detail}`);
    return;
  }

  els.submitReading.textContent = "Submitting…";
  showSubmitMessage("Photo uploaded. Saving your reading…", "info");

  const instagram = els.instagram.value.trim().replace(/^@+/, "");
  const payload = {
    bar_name: hasSelectedVenue ? (els.barName.value.trim() || typedVenueName) : typedVenueName,
    address: hasSelectedVenue ? els.barAddress.value.trim() : "",
    city: hasSelectedVenue ? els.barCity.value.trim() : "",
    state: hasSelectedVenue ? (els.barState.value.trim() || selectedVenue.state || "") : "",
    google_place_id: hasSelectedVenue
      ? (selectedVenue.googlePlaceId || (els.googlePlaceId ? els.googlePlaceId.value : "") || null)
      : null,
    latitude: hasSelectedVenue ? venueLat : null,
    longitude: hasSelectedVenue ? venueLng : null,
    beer_name: els.beerName.value.trim(),
    serve_type: els.serveType.value || "Draft",
    temperature_f: temp,
    measured_at: measuredDate.toISOString(),
    photo_path: photoPath,
    submitter_instagram: instagram ? `@${instagram}` : null,
    notes: els.notes.value.trim() || null,
    status: "pending"
  };

  const { error: insertError } = await supabaseClient
    .from("submissions")
    .insert(payload);

  if (insertError) {
    console.error("Submission insert failed:", insertError);
    els.submitReading.disabled = false;
    els.submitReading.textContent = "Submit for Verification";
    const detail = insertError.message || insertError.details || insertError.code || "Unknown database error";
    showSubmitMessage(`Photo uploaded, but submission failed: ${detail}`);
    return;
  }

  if (instagram) rememberInstagramHandle(`@${instagram}`);
  els.submissionFields.hidden = true;
  els.submissionSuccess.hidden = false;
}

els.sort.addEventListener("change", render);
els.temp.addEventListener("change", render);
els.search.addEventListener("input", render);
els.locate.addEventListener("click", useLocation);
els.venueSearch.addEventListener("input", () => {
  const term = els.venueSearch.value.trim();
  const requestId = ++venueSearchRequest;
  clearTimeout(venueSearchTimer);

  if (selectedVenue && term !== selectedVenue.name) {
    selectedVenue = null;
    els.barName.value = "";
    els.barAddress.value = "";
    els.barCity.value = "";
    els.barState.value = "CA";
    if (els.googlePlaceId) els.googlePlaceId.value = "";
    setVenueSelectionUI(false);
    els.venueStatus.classList.remove("selected");
    els.venueStatus.textContent = "";
  }

  if (!term) {
    setVenueSelectionUI(false);
    renderVenueResults(nearbyVenues);
    return;
  }

  const localMatches = fuzzyVenueMatches(term, 8);
  if (localMatches.length) renderVenueResults(rankVenueCandidates(term, localMatches));
  else closeVenueResults();
  venueSearchTimer = setTimeout(() => searchVenueByName(term, requestId), 280);
});

els.venueSearch.addEventListener("focus", () => {
  if (nearbyVenues.length && !selectedVenue) {
    const term = els.venueSearch.value.trim();
    if (!term) renderVenueResults(nearbyVenues);
  }
});

els.venueSearch.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeVenueResults();
    els.venueSearch.blur();
  }
});

document.addEventListener("click", event => {
  if (els.venueField && !els.venueField.contains(event.target)) closeVenueResults();
});

els.refreshVenues.addEventListener("click", startVenueLookup);

els.submit.addEventListener("click", () => {
  resetSubmissionForm();
  els.dialog.showModal();
  startVenueLookup();
});
els.close.addEventListener("click", () => els.dialog.close());
els.doneSubmission.addEventListener("click", () => els.dialog.close());
els.form.addEventListener("submit", submitColdie);
els.dialog.addEventListener("click", event => {
  if (event.target === els.dialog) els.dialog.close();
});


let lastReadingsRefresh = 0;
async function refreshReadingsIfNeeded(force = false) {
  const now = Date.now();
  if (!force && now - lastReadingsRefresh < 3000) return;
  lastReadingsRefresh = now;
  await loadReadings();
}

window.addEventListener("focus", () => refreshReadingsIfNeeded());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshReadingsIfNeeded();
});

syncMapLegendLabels();
refreshReadingsIfNeeded(true);