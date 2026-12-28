export const routes = {
  en: {
    home: "",
    transfers: "transfers",
    cleaning: "cleaning",
    rental: "rental",
    contact: "contact",
    privacy: "privacy",
    terms: "terms",
    confirmation: "confirmation",
  },
  pt: {
    home: "",
    transfers: "transferencias",
    cleaning: "limpeza",
    rental: "alojamento",
    contact: "contacto",
    privacy: "privacidade",
    terms: "termos",
    confirmation: "confirmação",
  },
} as const;

export type Locale = keyof typeof routes;
export type Page = keyof typeof routes.en;
