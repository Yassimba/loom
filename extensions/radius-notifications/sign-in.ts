/** Pi's own sign-in with Radius. It works outside Radius's frame too, and then opens the route after the "#". */
const SIGN_IN = "/_pi-roam/sign-in/radius/#route=";

export const signInAt = (route: string) => SIGN_IN + encodeURIComponent(route);

/**
 * Signs a page in that was opened at Pi's own address at Radius, such as an icon on an iPhone's Home Screen: Pi would
 * only say that it is signed out. In Radius's frame, Radius does this itself. A browser gets there only after signing in to Radius.
 */
export const SIGNED_OUT_SCRIPT = `(() => {
  if (window.parent !== window || !location.hostname.endsWith(".rdtun.com")) return;
  location.replace("${SIGN_IN}" + encodeURIComponent(location.pathname + location.search));
})();`;
