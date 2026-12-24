import { useLayoutEffect } from "react";
import { useBrandStore } from "@/stores/brandStore";
import { buildBrandingCss } from "@/lib/branding/brandCss";
import { setDynamicCss } from "@/lib/runtime/dynamicStyles";

const STYLE_ID = "app-branding-style";

/** Applies the user's colors, text size and grid sizes. Mount once in <App />. */
export function useBranding() {
  const primaryColor = useBrandStore((s) => s.primaryColor);
  const bgLight = useBrandStore((s) => s.bgLight);
  const bgDark = useBrandStore((s) => s.bgDark);
  const textLight = useBrandStore((s) => s.textLight);
  const textDark = useBrandStore((s) => s.textDark);
  const textScale = useBrandStore((s) => s.textScale);
  const folderSize = useBrandStore((s) => s.folderSize);
  const fileSize = useBrandStore((s) => s.fileSize);

  // Before the first paint, so the app does not start in the default colors.
  useLayoutEffect(() => {
    setDynamicCss(
      STYLE_ID,
      buildBrandingCss({
        primaryColor, bgLight, bgDark, textLight, textDark, textScale, folderSize, fileSize,
      })
    );
  }, [primaryColor, bgLight, bgDark, textLight, textDark, textScale, folderSize, fileSize]);
}
