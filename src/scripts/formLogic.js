import intlTelInput from "intl-tel-input";

// Google loader logic for auto-suggestions
((g) => {
  var h,
    a,
    k,
    p = "The Google Maps JavaScript API",
    c = "google",
    l = "importLibrary",
    q = "__ib__",
    m = document,
    b = window;

  b = b[c] || (b[c] = {});
  // @ts-ignore
  var d = b.maps || (b.maps = {}),
    r = new Set(),
    e = new URLSearchParams(),
    u = () =>
      h ||
      (h = new Promise(async (f, n) => {
        await (a = m.createElement("script"));

        e.set("libraries", [...r] + "");

        for (k in g) {
          e.set(
            k.replace(/[A-Z]/g, (t) => "_" + t[0].toLowerCase()),
            g[k],
          );
        }

        e.set("callback", c + ".maps." + q);

        a.src = `https://maps.${c}apis.com/maps/api/js?` + e;

        d[q] = f;

        a.onerror = () => {
          h = n(Error(p + " could not load."));
        };
        // @ts-ignore
        a.nonce = m.querySelector("script[nonce]")?.nonce || "";

        m.head.append(a);
      }));

  d[l]
    ? console.warn(p + " only loads once. Ignoring:", g)
    : (d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n)));
})({
  key: "AIzaSyC3-FmJX-YRpgVmmipQsXQHX82p94Vc4-g",
  v: "weekly",
});

let pickupPlace = null;
let dropoffPlace = null;
let selectedFixedRoute = null;
let latestRouteRequest = 0;
let isRouteLookupPending = false;

const PRICING = {
  PRICE_PER_KM: 0.72,
  MINIMUM_PRICE: 15,
  FARO_AIRPORT_SURCHARGE: 7,

  NIGHT_SURCHARGE_22_00: 10,
  NIGHT_SURCHARGE_00_04: 15,
  NIGHT_SURCHARGE_04_06: 10,

  LONG_DISTANCE_NIGHT_SURCHARGE: 20,
  LONG_DISTANCE_AIRPORT_PICKUP_SURCHARGE: 10,

  FARO_AIRPORT_PLACE_ID: "ChIJm5mnTbBSBQ0RRztnYx5VRCE",
  FARO_AIRPORT_LOCATION: { lat: 37.0144, lng: -7.9659 },
  FARO_AIRPORT_RADIUS_KM: 3,
};

const FLIGHT_FIELDS = [
  { id: "depart-time", en: "Flight departure time", pt: "Hora de partida do voo" },
  { id: "arrive-time", en: "Flight arrival time", pt: "Hora de chegada do voo" },
  { id: "flight-number", en: "Flight number", pt: "Número do voo" },
];

const MESSAGES = {
  chooseAddress: {
    en: "Choose your address from the list that appears under the box.",
    pt: "Escolha a sua morada na lista que aparece por baixo do campo.",
  },
  sameLocations: {
    en: "The pick-up and drop-off can't be the same place.",
    pt: "A recolha e o destino não podem ser o mesmo local.",
  },
  routeLoading: {
    en: "Loading this route, please wait a moment.",
    pt: "A carregar este percurso, aguarde um momento.",
  },
  routeFailed: {
    en: "We couldn't load this route. Please try again, or message us on WhatsApp.",
    pt: "Não foi possível carregar este percurso. Tente novamente ou envie-nos uma mensagem pelo WhatsApp.",
  },
  calculating: { en: "Calculating...", pt: "A calcular..." },
  estimatedPrice: { en: "Estimated Fare:", pt: "Preço estimado:" },
  fixedPrice: { en: "Fixed Price:", pt: "Preço fixo:" },
  includes: { en: "Includes", pt: "Inclui" },
  faroParking: { en: "Faro Airport parking", pt: "estacionamento no Aeroporto de Faro" },
  airportPickup: { en: "airport pick-up", pt: "recolha no aeroporto" },
  night: { en: "night-time", pt: "período noturno" },
};

function getMessage(key) {
  const isPortuguese = document.querySelector("#booking-form")?.dataset.locale === "pt";

  return MESSAGES[key][isPortuguese ? "pt" : "en"];
}

function getDistanceKm(from, to) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latDistance = toRadians(to.lat - from.lat);
  const lngDistance = toRadians(to.lng - from.lng);

  const a =
    Math.sin(latDistance / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(lngDistance / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Google lists Faro Airport under several place IDs (terminal, arrivals...), so also match any airport-type place beside it.
function isFaroAirport(place) {
  if (!place) return false;
  if (place.id === PRICING.FARO_AIRPORT_PLACE_ID) return true;
  if (!place.types?.includes("airport") || !place.location) return false;

  const placeLocation = { lat: place.location.lat(), lng: place.location.lng() };

  return getDistanceKm(placeLocation, PRICING.FARO_AIRPORT_LOCATION) <= PRICING.FARO_AIRPORT_RADIUS_KM;
}

async function getDrivingDistanceKm(pickupPlace, dropoffPlace) {
  const { Route } = await google.maps.importLibrary("routes");

  if (!pickupPlace || !dropoffPlace) {
    throw new Error("Pickup and drop-off locations are required.");
  }

  const { routes } = await Route.computeRoutes({
    origin: pickupPlace,
    destination: dropoffPlace,
    travelMode: "DRIVING",
    fields: ["distanceMeters"],
  });

  if (!routes?.length) {
    throw new Error("No driving route could be found.");
  }

  return routes[0].distanceMeters / 1000;
}

function calculateTimeSurcharge(pickupTime) {
  const [hours, minutes] = pickupTime.split(":").map(Number);
  const totalMinutes = hours * 60 + minutes;

  if (totalMinutes >= 22 * 60) {
    return PRICING.NIGHT_SURCHARGE_22_00;
  } else if (totalMinutes < 4 * 60) {
    return PRICING.NIGHT_SURCHARGE_00_04;
  } else if (totalMinutes < 6 * 60) {
    return PRICING.NIGHT_SURCHARGE_04_06;
  }

  return 0;
}

function calculateLongDistanceTimeSurcharge(pickupTime) {
  const [hours] = pickupTime.split(":").map(Number);

  return hours >= 22 || hours < 6 ? PRICING.LONG_DISTANCE_NIGHT_SURCHARGE : 0;
}

function calculatePrice(distanceKm, pickupPlace, pickupTime) {
  let price = distanceKm * PRICING.PRICE_PER_KM;

  if (distanceKm > 150) {
    const longDistanceKm = distanceKm - 150;
    price += Math.pow(longDistanceKm, 1.35) * 0.18;
  }

  price = Math.max(PRICING.MINIMUM_PRICE, price);

  if (isFaroAirport(pickupPlace)) {
    price += PRICING.FARO_AIRPORT_SURCHARGE;
  }

  price += calculateTimeSurcharge(pickupTime);

  return Math.round(price);
}

function getFixedRouteSurcharges(pickupTime) {
  const isLongDistance = selectedFixedRoute.airport !== "faro";
  const surcharges = [];

  if (isFaroAirport(pickupPlace)) {
    surcharges.push({ key: "faroParking", amount: PRICING.FARO_AIRPORT_SURCHARGE });
  } else if (isLongDistance && isAirportPickup()) {
    surcharges.push({ key: "airportPickup", amount: PRICING.LONG_DISTANCE_AIRPORT_PICKUP_SURCHARGE });
  }

  if (pickupTime) {
    const nightSurcharge = isLongDistance
      ? calculateLongDistanceTimeSurcharge(pickupTime)
      : calculateTimeSurcharge(pickupTime);

    if (nightSurcharge) {
      surcharges.push({ key: "night", amount: nightSurcharge });
    }
  }

  return surcharges;
}

function calculateSelectedFixedRoutePrice(pickupTime) {
  if (!selectedFixedRoute) return 0;

  const surcharges = getFixedRouteSurcharges(pickupTime);

  return Math.round(surcharges.reduce((total, surcharge) => total + surcharge.amount, selectedFixedRoute.price));
}

function updatePriceDetails() {
  const priceLabel = document.querySelector("#price-label");
  const priceNote = document.querySelector("#price-note");

  if (!priceLabel || !priceNote) return;

  const pickupTime = document.querySelector('input[type="time"]')?.value;
  const surcharges = selectedFixedRoute ? getFixedRouteSurcharges(pickupTime) : [];

  priceLabel.textContent = getMessage(selectedFixedRoute ? "fixedPrice" : "estimatedPrice");
  priceNote.textContent = surcharges.length
    ? `${getMessage("includes")} ${surcharges.map((surcharge) => `${getMessage(surcharge.key)} +\u00a0€${surcharge.amount}`).join(", ")}`
    : "";
  priceNote.hidden = !surcharges.length;
}

function showFixedRoutePrice() {
  const priceOutput = document.querySelector("#price");
  const pickupTime = document.querySelector('input[type="time"]')?.value;

  if (priceOutput) {
    priceOutput.textContent = ` €${calculateSelectedFixedRoutePrice(pickupTime)}`;
  }

  updatePriceDetails();
}

async function calculateBookingPrice() {
  if (selectedFixedRoute) {
    showFixedRoutePrice();

    return;
  }

  if (!pickupPlace || !dropoffPlace) return;

  const priceOutput = document.querySelector("#price");

  priceOutput.textContent = getMessage("calculating");

  try {
    const distanceKm = await getDrivingDistanceKm(pickupPlace, dropoffPlace);

    const timeInput = document.querySelector('input[type="time"]');

    const price = calculatePrice(distanceKm, pickupPlace, timeInput.value);

    priceOutput.textContent = ` €${price}`;
  } catch (error) {
    console.error("Price calculation error:", error);
    priceOutput.textContent = "--";
  }
}

function getFixedRouteFromButton(button) {
  const routeList = button?.closest(".popular-routes");
  const fixedPrice = Number(button?.dataset.fixedPrice);

  if (!routeList || !button.dataset.placeId || !Number.isFinite(fixedPrice) || fixedPrice <= 0) {
    return;
  }

  return {
    name: button.dataset.routeName,
    placeId: button.dataset.placeId,
    price: fixedPrice,
    airport: routeList.dataset.airport,
    airportName: routeList.dataset.airportName,
    airportPlaceId: routeList.dataset.airportPlaceId,
  };
}

// The route cards link here with ?route=<name>, and they are all Faro Airport routes.
function getRouteButtonFromUrl() {
  const routeName = new URLSearchParams(window.location.search).get("route");

  if (!routeName) return;

  return [...document.querySelectorAll('.popular-routes[data-airport="faro"] .popular-route-button')].find(
    (button) => button.dataset.routeName === routeName,
  );
}

function isAirportPickup() {
  return isFaroAirport(pickupPlace) || (Boolean(pickupPlace) && pickupPlace.id === selectedFixedRoute?.airportPlaceId);
}

function updateFixedRouteSelectionUI() {
  document.querySelectorAll(".popular-route-button").forEach((button) => {
    const isSelected =
      Boolean(selectedFixedRoute) &&
      button.dataset.routeName === selectedFixedRoute.name &&
      button.closest(".popular-routes")?.dataset.airport === selectedFixedRoute.airport;

    button.classList.toggle("is-selected", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });
}

function clearSelectedFixedRoute() {
  latestRouteRequest++;
  isRouteLookupPending = false;

  if (!selectedFixedRoute) return;

  selectedFixedRoute = null;

  updateFixedRouteSelectionUI();

  const priceOutput = document.querySelector("#price");

  if (priceOutput) {
    priceOutput.textContent = "--";
  }

  updatePriceDetails();
  updateNotesForRoute();
}

// The route shows as chosen straight away from the button's data; Google only confirms the places behind it.
async function applySelectedFixedRoute(button) {
  const route = getFixedRouteFromButton(button);
  const pickupInput = document.querySelector("#pickup");
  const dropoffInput = document.querySelector("#dropoff");

  if (!route || !pickupInput || !dropoffInput) return;

  const requestId = ++latestRouteRequest;

  isRouteLookupPending = true;
  selectedFixedRoute = route;
  pickupPlace = null;
  dropoffPlace = null;

  pickupInput.value = route.name;
  dropoffInput.value = route.airportName;
  pickupInput.setCustomValidity(getMessage("routeLoading"));
  dropoffInput.setCustomValidity("");

  updateFixedRouteSelectionUI();
  updateNotesForRoute();
  updateFlightFieldsForPickup();
  showFixedRoutePrice();

  try {
    const { Place } = await google.maps.importLibrary("places");

    const routePickup = new Place({
      id: route.placeId,
    });

    const airportDropoff = new Place({
      id: route.airportPlaceId,
    });

    const fields = ["displayName", "formattedAddress", "location"];

    await Promise.all([routePickup.fetchFields({ fields }), airportDropoff.fetchFields({ fields })]);

    if (requestId !== latestRouteRequest) return;

    isRouteLookupPending = false;

    if (!routePickup.location || !airportDropoff.location) {
      throw new Error("Could not retrieve the route locations.");
    }

    pickupPlace = routePickup;
    dropoffPlace = airportDropoff;
    pickupInput.setCustomValidity("");

    updateFlightFieldsForPickup();
    showFixedRoutePrice();
  } catch (error) {
    if (requestId !== latestRouteRequest) return;

    clearFixedRouteJourney();
    pickupInput.setCustomValidity(getMessage("routeFailed"));
    pickupInput.reportValidity();
  }
}

function validateLocations() {
  const dropoffInput = document.querySelector("#dropoff");

  if (!pickupPlace?.id || !dropoffPlace?.id) {
    return;
  }

  if (pickupPlace.id === dropoffPlace.id) {
    dropoffInput.setCustomValidity(getMessage("sameLocations"));
  } else {
    dropoffInput.setCustomValidity("");
  }
}

function setupLocationSwap() {
  const swapButton = document.querySelector("#swap-locations");

  if (!swapButton || swapButton.dataset.initialized === "true") return;

  swapButton.dataset.initialized = "true";

  swapButton.addEventListener("click", () => {
    const pickupInput = document.querySelector("#pickup");
    const dropoffInput = document.querySelector("#dropoff");
    const pickupSuggestions = document.querySelector("#pickup-suggestions");
    const dropoffSuggestions = document.querySelector("#dropoff-suggestions");

    if (!pickupInput || !dropoffInput) return;

    [pickupPlace, dropoffPlace] = [dropoffPlace, pickupPlace];

    [pickupInput.value, dropoffInput.value] = [dropoffInput.value, pickupInput.value];

    pickupInput.setCustomValidity(pickupPlace ? "" : getMessage("chooseAddress"));

    dropoffInput.setCustomValidity(dropoffPlace ? "" : getMessage("chooseAddress"));

    for (const list of [pickupSuggestions, dropoffSuggestions]) {
      if (list) {
        list.replaceChildren();
        list.classList.remove("is-open");
      }
    }

    validateLocations();
    updateNotesForRoute();
    updateFlightFieldsForPickup();

    void calculateBookingPrice();
  });
}

// A fixed route needs the exact address, so the notes field moves up under the routes and the "Other details" section is hidden.
function moveNotesField(form, isFixedRoute) {
  const notesField = form.querySelector("#notes")?.closest(".transfer-form__field");
  const addressSlot = form.querySelector(".transfer-form__address-slot");
  const otherDetails = form.querySelector(".transfer-form__other-details");

  if (!notesField || !addressSlot || !otherDetails) return;

  const targetParent = isFixedRoute ? addressSlot : otherDetails;

  otherDetails.hidden = isFixedRoute;

  if (targetParent.contains(notesField)) return;

  targetParent.append(notesField);

  if (isFixedRoute && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    notesField.animate(
      [
        { opacity: 0, transform: "translateY(-0.5rem)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 300, easing: "ease-out" },
    );
  }
}

function updateNotesForRoute() {
  const notesInput = document.querySelector("#notes");
  const notesLabel = document.querySelector('label[for="notes"]');
  const form = notesInput?.closest("form");

  if (!notesInput || !notesLabel || !form) return;

  const locale = form.dataset.locale;
  const isPortuguese = locale === "pt";
  const needsAddress = Boolean(selectedFixedRoute);
  const needsDropoffAddress = isAirportPickup();

  moveNotesField(form, needsAddress);

  if (needsAddress && needsDropoffAddress) {
    notesLabel.textContent = isPortuguese ? "Morada completa de destino *" : "Full drop-off address *";

    notesInput.required = true;
    notesInput.placeholder = isPortuguese
      ? "Nome do imóvel, número da porta e rua. Indique também aqui outros pedidos, como cadeiras para criança (ISOFIX), uma paragem intermédia ou um animal numa caixa de transporte."
      : "Property name, door number and street. Add any other requests here too, like child seats (ISOFIX), an extra stop or a pet in a carrier.";
  } else if (needsAddress) {
    notesLabel.textContent = isPortuguese ? "Morada completa de recolha *" : "Full pick-up address *";

    notesInput.required = true;
    notesInput.placeholder = isPortuguese
      ? "Nome do imóvel, número da porta e rua. Indique também aqui outros pedidos, como cadeiras para criança (ISOFIX), uma paragem intermédia ou um animal numa caixa de transporte."
      : "Property name, door number and street. Add any other requests here too, like child seats (ISOFIX), an extra stop or a pet in a carrier.";
  } else {
    notesLabel.textContent = isPortuguese
      ? "Informações adicionais / pedidos especiais"
      : "Additional information / special requests";

    notesInput.required = false;
    notesInput.placeholder = isPortuguese
      ? "Precisa de cadeiras para criança (ISOFIX), uma paragem intermédia ou transporte de animais numa caixa de transporte?"
      : "Do you need child seats (ISOFIX), an intermediate stop or pet transport in a carrier?";
  }
}

function updateFlightFieldsForPickup() {
  const form = document.querySelector("#booking-form");

  if (!form) return;

  const isPortuguese = form.dataset.locale === "pt";
  const isRequired = isAirportPickup();
  const optionalText = isPortuguese ? "(opcional)" : "(optional)";

  FLIGHT_FIELDS.forEach((field) => {
    const input = form.querySelector(`#${field.id}`);
    const label = form.querySelector(`label[for="${field.id}"]`);

    if (!input || !label) return;

    input.required = isRequired;
    label.textContent = `${isPortuguese ? field.pt : field.en} ${isRequired ? "*" : optionalText}`;
  });
}

function setupPopularRouteButtons() {
  const routeButtons = document.querySelectorAll(".popular-route-button");

  routeButtons.forEach((button) => {
    if (button.dataset.initialized === "true") return;

    button.dataset.initialized = "true";

    button.addEventListener("click", async () => {
      await applySelectedFixedRoute(button);
    });
  });
}
document.addEventListener("astro:page-load", setupPopularRouteButtons);

let latestRouteListChange = 0;

// Fades the open list out, then resizes the area to the new list and fades it in, so the two never overlap.
async function openRouteList(routeList) {
  const listsWrapper = document.querySelector(".transfer-form__route-lists");

  if (!listsWrapper) return;

  document.querySelectorAll(".transfer-form__airports button").forEach((button) => {
    button.setAttribute("aria-expanded", String(button.getAttribute("aria-controls") === routeList?.id));
  });

  const currentList = listsWrapper.querySelector(".popular-routes.is-open");

  if (currentList === routeList) {
    // Clicking back before a switch finishes: stop the pending fade so the list still showing stays.
    if (currentList?.getAnimations().length) {
      latestRouteListChange++;
      listsWrapper.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
    }

    return;
  }

  const changeId = ++latestRouteListChange;
  const isReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const startHeight = listsWrapper.offsetHeight;
  const startOpacity = currentList ? getComputedStyle(currentList).opacity : 1;

  listsWrapper.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());

  if (currentList && !isReducedMotion) {
    const heldHeight = { height: `${startHeight}px`, overflow: "hidden" };

    listsWrapper.animate([heldHeight, heldHeight], { duration: 150 });

    try {
      await currentList.animate([{ opacity: startOpacity }, { opacity: 0 }], { duration: 150, easing: "ease-out" })
        .finished;
    } catch {
      return;
    }

    if (changeId !== latestRouteListChange) return;
  }

  currentList?.classList.remove("is-open");
  routeList?.classList.add("is-open");

  if (isReducedMotion) return;

  const endHeight = listsWrapper.offsetHeight;

  listsWrapper.animate(
    [
      { height: `${startHeight}px`, overflow: "hidden" },
      { height: `${endHeight}px`, overflow: "hidden" },
    ],
    { duration: 350, easing: "ease-in-out" },
  );

  routeList?.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 300,
    delay: 50,
    easing: "ease-out",
    fill: "backwards",
  });
}

function clearFixedRouteJourney() {
  clearSelectedFixedRoute();

  pickupPlace = null;
  dropoffPlace = null;

  for (const input of [document.querySelector("#pickup"), document.querySelector("#dropoff")]) {
    if (!input) continue;

    input.value = "";
    input.setCustomValidity(getMessage("chooseAddress"));
  }

  const priceOutput = document.querySelector("#price");

  if (priceOutput) {
    priceOutput.textContent = "--";
  }

  updateFlightFieldsForPickup();
}

function setupAirportButtons() {
  document.querySelectorAll(".transfer-form__airports button").forEach((button) => {
    if (button.dataset.initialized === "true") return;

    button.dataset.initialized = "true";

    button.addEventListener("click", () => {
      const isOpen = button.getAttribute("aria-expanded") === "true";

      if (selectedFixedRoute || isRouteLookupPending) {
        clearFixedRouteJourney();
      }

      openRouteList(isOpen ? null : document.getElementById(button.getAttribute("aria-controls")));
    });
  });
}
document.addEventListener("astro:page-load", setupAirportButtons);

// Google maps auto-complete suggestion logic for pickup and drop off
async function initMapsAuto() {
  const pickupInput = document.querySelector("#pickup");
  const pickupSuggestions = document.querySelector("#pickup-suggestions");
  const dropoffInput = document.querySelector("#dropoff");
  const dropoffSuggestions = document.querySelector("#dropoff-suggestions");

  pickupPlace = null;
  dropoffPlace = null;
  selectedFixedRoute = null;
  updateFlightFieldsForPickup();
  updateFixedRouteSelectionUI();

  let places;

  try {
    places = await google.maps.importLibrary("places");
  } catch (error) {
    console.error("Google Maps could not load:", error);
    return;
  }

  const { AutocompleteSuggestion, AutocompleteSessionToken } = places;

  async function setupAutocomplete(input, suggestionsList, setPlace) {
    if (!input || !suggestionsList) return;

    let sessionToken = new AutocompleteSessionToken();
    let debounceTimer;
    let latestRequest = 0;

    input.setCustomValidity(getMessage("chooseAddress"));

    input.addEventListener("input", () => {
      clearSelectedFixedRoute();
      openRouteList(null);
      setPlace(null);
      input.setCustomValidity(getMessage("chooseAddress"));

      const value = input.value.trim();
      const requestId = ++latestRequest;

      clearTimeout(debounceTimer);

      if (value.length < 3) {
        suggestionsList.innerHTML = "";
        suggestionsList.classList.remove("is-open");
        return;
      }

      debounceTimer = setTimeout(async () => {
        try {
          const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: value,
            includedRegionCodes: ["pt", "es"],
            sessionToken,
          });

          if (requestId !== latestRequest) return;

          suggestionsList.innerHTML = "";

          suggestions.forEach((suggestion) => {
            const prediction = suggestion.placePrediction;
            if (!prediction) return;

            const item = document.createElement("li");
            const button = document.createElement("button");

            button.type = "button";
            button.textContent = prediction.text?.toString() ?? "";
            item.append(button);

            button.addEventListener("click", async () => {
              const place = prediction.toPlace();

              await place.fetchFields({
                fields: ["displayName", "formattedAddress", "location", "types"],
              });

              setPlace(place);
              input.value = prediction.text?.toString() ?? "";
              input.setCustomValidity("");

              suggestionsList.innerHTML = "";
              suggestionsList.classList.remove("is-open");
              input.focus();

              validateLocations();
              sessionToken = new AutocompleteSessionToken();
              calculateBookingPrice();
            });

            suggestionsList.appendChild(item);
          });

          suggestionsList.classList.toggle("is-open", suggestionsList.children.length > 0);
        } catch (error) {
          console.error("Autocomplete error:", error);
        }
      }, 200);
    });
  }

  setupAutocomplete(pickupInput, pickupSuggestions, (place) => {
    pickupPlace = place;
    updateFlightFieldsForPickup();
  });

  setupAutocomplete(dropoffInput, dropoffSuggestions, (place) => {
    dropoffPlace = place;
  });

  const urlRouteButton = getRouteButtonFromUrl();

  if (urlRouteButton) {
    openRouteList(urlRouteButton.closest(".popular-routes"));
  }

  await applySelectedFixedRoute(urlRouteButton);

  setupLocationSwap();

  const timeInput = document.querySelector('input[type="time"]');

  timeInput?.addEventListener("change", calculateBookingPrice);
}
document.addEventListener("astro:page-load", initMapsAuto);

window.getBookingLocations = () => ({
  pickup: pickupPlace,
  dropoff: dropoffPlace,
});

let iti;

function initPhoneInput() {
  const phoneInput = document.querySelector("#phone");

  if (!phoneInput) return;

  iti = intlTelInput(phoneInput, {
    initialCountry: "pt",
    separateDialCode: true,
    loadUtils: () => import("intl-tel-input/utils"),
  });

  const clearPhoneError = () => phoneInput.setCustomValidity("");

  phoneInput.addEventListener("input", clearPhoneError);
  phoneInput.addEventListener("countrychange", clearPhoneError);
}
document.addEventListener("astro:page-load", initPhoneInput);

// Current date and time in Portugal (where the transfers take place),
// so the check is the same whatever time zone the customer's device is in.
function getPortugalNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

function validateBookingDateTime() {
  const form = document.querySelector("#booking-form");
  const dateInput = document.querySelector('#booking-form input[type="date"]');
  const timeInput = document.querySelector('#booking-form input[type="time"]#time');

  if (!form || !dateInput || !timeInput) return true;

  const isPortuguese = form.dataset.locale === "pt";
  const now = getPortugalNow();
  const date = dateInput.value;
  const time = timeInput.value;

  dateInput.min = now.date;

  let dateMessage = "";
  let timeMessage = "";

  if (date && date < now.date) {
    dateMessage = isPortuguese
      ? "Por favor, escolha uma data futura."
      : "Please choose a date that is not in the past.";
  } else if (date && time && date === now.date && time <= now.time) {
    timeMessage = isPortuguese
      ? "Por favor, escolha uma hora futura."
      : "Please choose a time that is not in the past.";
  }

  dateInput.setCustomValidity(dateMessage);
  timeInput.setCustomValidity(timeMessage);

  return !dateMessage && !timeMessage;
}

function initDateInput() {
  const dateInput = document.querySelector('#booking-form input[type="date"]');
  const timeInput = document.querySelector('#booking-form input[type="time"]#time');

  if (!dateInput) return;

  dateInput.min = getPortugalNow().date;

  dateInput.addEventListener("change", validateBookingDateTime);
  timeInput?.addEventListener("change", validateBookingDateTime);
}
document.addEventListener("astro:page-load", initDateInput);

// A page restored with the Back button keeps its disabled submit button from the earlier booking.
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;

  document.querySelector('#booking-form button[type="submit"]')?.removeAttribute("disabled");
});

// Form submission logic
const appsScriptUrl =
  "https://script.google.com/macros/s/AKfycbw4H1RmVYHh4BEVFu_lxPLJqgy_N6R1Uqms0OAqW8mroVkJhKgUg56WxdUypUBL1Ew1/exec";

document.addEventListener("submit", async (event) => {
  const form = event.target;

  if (!(form instanceof HTMLFormElement) || form.id !== "booking-form") {
    return;
  }

  event.preventDefault();

  const submitButton = form.querySelector('button[type="submit"]');

  if (!submitButton || submitButton.disabled) return;

  // Re-check at submit time, as the chosen time may have passed while the form was open.
  if (!validateBookingDateTime()) {
    form.reportValidity();
    return;
  }

  submitButton.disabled = true;

  try {
    if (!iti) {
      throw new Error("Phone input has not been initialised.");
    }

    await iti.promise;

    if (!iti.isValidNumber()) {
      const phoneInput = form.querySelector("#phone");

      submitButton.disabled = false;
      phoneInput.setCustomValidity(
        form.dataset.locale === "pt"
          ? "Por favor, introduza um número de telefone válido para o país selecionado."
          : "Please enter a valid phone number for the selected country.",
      );
      phoneInput.reportValidity();
      return;
    }

    const formData = new FormData(form);
    const locations = window.getBookingLocations();

    const pickupTime = formData.get("time");

    const price = selectedFixedRoute
      ? calculateSelectedFixedRoutePrice(pickupTime)
      : calculatePrice(await getDrivingDistanceKm(locations.pickup, locations.dropoff), locations.pickup, pickupTime);

    const data = {
      name: formData.get("name"),
      email: formData.get("email"),
      phone: iti.getNumber(),
      pickup: formData.get("pickup"),
      dropoff: formData.get("dropoff"),
      pickupPlaceId: locations.pickup?.id ?? null,
      pickupLatitude: locations.pickup?.location?.lat() ?? null,
      pickupLongitude: locations.pickup?.location?.lng() ?? null,
      dropoffPlaceId: locations.dropoff?.id ?? null,
      dropoffLatitude: locations.dropoff?.location?.lat() ?? null,
      dropoffLongitude: locations.dropoff?.location?.lng() ?? null,
      price,
      date: formData.get("date"),
      time: formData.get("time"),
      passengers: formData.get("passengers"),
      bags: formData.get("bags"),
      flightNumber: formData.get("flight-number"),
      departTime: formData.get("depart-time"),
      arriveTime: formData.get("arrive-time"),
      notes: formData.get("notes"),
    };

    fetch(appsScriptUrl, {
      method: "POST",
      mode: "no-cors",
      redirect: "follow",
      keepalive: true,
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(data),
    });

    const locale = form.dataset.locale;

    window.location.href = locale === "pt" ? "/pt/confirmação/" : "/confirmation/";
  } catch (error) {
    console.error("Submission error:", error);
    submitButton.disabled = false;
  }
});
