import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://luisferreira.pt",
  integrations: [
    sitemap({
      filter: (page) => !decodeURI(page).includes("/confirmation/") && !decodeURI(page).includes("/confirmação/"),
    }),
  ],
  i18n: {
    defaultLocale: "en",
    locales: ["en", "pt"],
  },
  vite: { build: { cssTarget: ["safari16.4", "chrome111", "edge111", "firefox114"] } },
});
