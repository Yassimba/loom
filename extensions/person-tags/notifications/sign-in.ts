const SIGN_IN = "/_pi-roam/sign-in/radius/#route=";

export const signInAt = (route: string) => SIGN_IN + encodeURIComponent(route);

export const SIGNED_OUT_SCRIPT = `(() => {
  if (window.parent !== window || !location.hostname.endsWith(".rdtun.com")) return;
  location.replace("${SIGN_IN}" + encodeURIComponent(location.pathname + location.search));
})();`;
