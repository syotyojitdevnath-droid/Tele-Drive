/**
 * Styles that are created while the app runs.
 *
 * In the packaged app Tauri adds a one-time code (nonce) to the security policy for styles. From then
 * on browsers ignore 'unsafe-inline' and drop every <style> element without that code, silently. That
 * is why Customize saved its settings but changed nothing on a phone, although it worked in
 * development, where the policy has no nonce. Stylesheets built through the CSS object model are not
 * inline styles, so they need no exception in the policy.
 */

/** The code of this page's policy. Tauri puts it on the <style> element in index.html. */
export function getStyleNonce(): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce || undefined;
}

/** Hands the code to libraries that look for it, such as the scroll lock of dialogs and menus. */
export function shareStyleNonce(): void {
  const nonce = getStyleNonce();
  if (nonce) (window as unknown as { __webpack_nonce__?: string }).__webpack_nonce__ = nonce;
}

const sheets = new Map<string, { replace: (css: string) => void }>();

function createSheet(id: string): { replace: (css: string) => void } {
  try {
    const sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return { replace: (css) => sheet.replaceSync(css) };
  } catch {
    // Older Safari and Linux WebViews cannot do this. There the element carries the code.
    const element = document.createElement("style");
    element.id = id;
    const nonce = getStyleNonce();
    if (nonce) element.nonce = nonce;
    document.head.appendChild(element);
    return {
      replace: (css) => {
        element.textContent = css;
      },
    };
  }
}

/** Replaces the CSS that was set under this id. It wins over the app's own stylesheet. */
export function setDynamicCss(id: string, css: string): void {
  let sheet = sheets.get(id);
  if (!sheet) {
    sheet = createSheet(id);
    sheets.set(id, sheet);
  }
  sheet.replace(css);
}
