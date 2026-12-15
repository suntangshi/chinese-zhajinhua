export const BASE = location.pathname.startsWith("/cloud-poker")
  ? "/cloud-poker"
  : "";
export const asset = (url: string) =>
  BASE && url.startsWith("/") && !url.startsWith(BASE + "/") ? BASE + url : url;
export const api = (url: string, options?: RequestInit) =>
  fetch(BASE + url, options);
