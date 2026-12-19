// Google Places venue suggestions: worldwide, with relevance before proximity.
const DEFAULT_CENTER = { latitude: 33.85, longitude: -118.32 };

function numberOrNull(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function validCoords(lat, lng) {
  return lat !== null && lng !== null && Number.isFinite(lat) &&
    Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function distanceMeters(center, lat, lng) {
  if (!validCoords(lat, lng)) return null;
  const rad = degrees => degrees * Math.PI / 180;
  const dLat = rad(lat - center.latitude);
  const dLng = rad(lng - center.longitude);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(center.latitude)) * Math.cos(rad(lat)) * Math.sin(dLng / 2) ** 2;
  return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}

function tokens(value) {
  return String(value || "").normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/['’`]/g, "").replace(/&/g, " and ")
    .match(/[\p{L}\p{N}]+/gu) || [];
}

// A fully qualified match (e.g. Topgolf + El Segundo in its address)
// outranks an incomplete one hundreds of miles away, even if closer
// to the user's GPS. Among comparable matches, distance decides.
function relevance(query, item) {
  const q = tokens(query).filter(word => !["in", "near"].includes(word));
  const n = tokens(item.mainText);
  const a = tokens(item.secondaryText);
  if (!q.length || !n.length) return 0;
  const matches = (word, list, i) => list.some(t => t === word ||
    (i === q.length - 1 && word.length >= 3 && t.startsWith(word)));
  const inName = q.map((word, i) => matches(word, n, i));
  const covered = q.every((word, i) => inName[i] || matches(word, a, i));
  const significantName = q.some((word, i) => inName[i] &&
    !["the", "a", "an", "and", "of", "in", "at", "el", "la", "de"].includes(word));
  if (significantName && covered) return 3;
  if (significantName) return 1;
  return 0;
}

function addressFields(place) {
  const parts = place.addressComponents || [];
  const get = (...types) => {
    for (const type of types) {
      const part = parts.find(p => p.types?.includes(type));
      if (part) return part;
    }
    return {};
  };
  const street = [get("street_number").longText, get("route").longText].filter(Boolean).join(" ");
  const city = get("locality", "postal_town", "sublocality_level_1", "administrative_area_level_2").longText || "";
  const state = get("administrative_area_level_1");
  return {
    street, city, state: state.shortText || state.longText || "",
    country: get("country").longText || "",
    address: street || place.formattedAddress || ""
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return res.status(503).json({ error: "GOOGLE_MAPS_API_KEY is missing in Vercel" });
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.status(200).json({ suggestions: [] });

  const lat = numberOrNull(req.query.lat);
  const lng = numberOrNull(req.query.lng);
  const hasLocation = validCoords(lat, lng);
  // Use the brand's home region only as a soft preference when GPS is
  // unavailable; never pass a country filter or a location restriction.
  const center = hasLocation ? { latitude: lat, longitude: lng } : DEFAULT_CENTER;
  const locationBias = { circle: { center, radius: 50000 } };

  async function google(path, requestBody, fieldMask) {
    const response = await fetch("https://places.googleapis.com/v1/places:" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": fieldMask.join(",")
      },
      body: JSON.stringify(requestBody)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || body?.message || `Google HTTP ${response.status}`);
    return body;
  }

  async function fetchAutocomplete() {
    const body = await google("autocomplete", {
      input: q, languageCode: "en", locationBias, origin: center
    }, [
      "suggestions.placePrediction.placeId",
      "suggestions.placePrediction.text.text",
      "suggestions.placePrediction.structuredFormat.mainText.text",
      "suggestions.placePrediction.structuredFormat.secondaryText.text",
      "suggestions.placePrediction.distanceMeters"
    ]);
    return (body.suggestions || []).map(item => item.placePrediction).filter(Boolean)
      .map(p => ({
        placeId: p.placeId,
        text: p.text?.text || "",
        mainText: p.structuredFormat?.mainText?.text || p.text?.text || "",
        secondaryText: p.structuredFormat?.secondaryText?.text || p.text?.text || "",
        distanceMeters: numberOrNull(p.distanceMeters),
        source: "autocomplete"
      })).filter(p => p.placeId && p.mainText);
  }

  async function fetchTextSearch() {
    const body = await google("searchText", {
      textQuery: q, languageCode: "en", pageSize: 20, locationBias
    }, [
      "places.id", "places.displayName", "places.formattedAddress",
      "places.location", "places.addressComponents"
    ]);
    return (body.places || []).map(place => {
      const lat = numberOrNull(place.location?.latitude);
      const lng = numberOrNull(place.location?.longitude);
      return {
        placeId: place.id,
        text: [place.displayName?.text, place.formattedAddress].filter(Boolean).join(", "),
        mainText: place.displayName?.text || "",
        secondaryText: place.formattedAddress || "",
        ...addressFields(place),
        lat, lng,
        distanceMeters: distanceMeters(center, lat, lng),
        source: "text-search"
      };
    }).filter(p => p.placeId && p.mainText);
  }

  try {
    const [ar, tr] = await Promise.allSettled([fetchAutocomplete(), fetchTextSearch()]);
    const autocomplete = ar.status === "fulfilled" ? ar.value : [];
    const textSearch = tr.status === "fulfilled" ? tr.value : [];
    if (ar.status === "rejected") console.warn("Google Autocomplete failed:", ar.reason?.message);
    if (tr.status === "rejected") console.warn("Google Text Search failed:", tr.reason?.message);
    if (ar.status === "rejected" && tr.status === "rejected") {
      return res.status(502).json({ error: "Google Places search failed" });
    }

    const byId = new Map(textSearch.map(item => [item.placeId, item]));
    for (const item of autocomplete) {
      const existing = byId.get(item.placeId);
      byId.set(item.placeId, existing ? {
        ...item, ...existing,
        distanceMeters: existing.distanceMeters ?? item.distanceMeters,
        source: "text-search+autocomplete"
      } : item);
    }

    const suggestions = [...byId.values()].map((item, index) => ({
      ...item, rankTier: relevance(q, item), _index: index
    })).sort((a, b) =>
      b.rankTier - a.rankTier ||
      // Preserve Google's order for weak/typo matches, rather than
      // promoting arbitrary nearby businesses over the intended venue.
      (a.rankTier > 0 ? (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity) : 0) ||
      a._index - b._index
    ).slice(0, 10).map(({ _index, ...item }) => ({
      ...item,
      // A default regional bias is not the user's physical distance.
      distanceFromUser: hasLocation
    }));

    return res.status(200).json({
      suggestions,
      diagnostics: { autocompleteCount: autocomplete.length, textSearchCount: textSearch.length }
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Places lookup failed" });
  }
}
