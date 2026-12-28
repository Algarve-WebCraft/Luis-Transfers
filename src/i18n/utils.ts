import { routes, type Locale, type Page } from "./routes";

export function getLocalizedPath(locale: Locale, page: Page) {
  const slug = routes[locale][page];

  if (locale === "en") {
    return slug ? `/${slug}/` : "/";
  }

  return slug ? `/pt/${slug}/` : "/pt/";
}

export function getCurrentPage(locale: Locale, pathname: string) {
  const currentPath = decodeURI(pathname).replace(/\/+$/, "") || "/";

  return (Object.keys(routes[locale]) as Page[]).find((page) => {
    const path = getLocalizedPath(locale, page);
    return (path.replace(/\/+$/, "") || "/") === currentPath;
  });
}
