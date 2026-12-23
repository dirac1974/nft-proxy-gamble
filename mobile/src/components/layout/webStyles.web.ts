import { palette } from "@/theme";

// Global rules React Native styles cannot express: keyboard focus ring, reduced motion, scrollbars.
export function installWebStyles(): void {
  if (document.getElementById("aurum-global")) return;
  const style = document.createElement("style");
  style.id = "aurum-global";
  style.textContent = `
    html, body, #root { background: ${palette.bg}; }
    #root { display: flex; flex-direction: column; }
    *:focus { outline: none; }
    *:focus-visible { outline: 2px solid ${palette.goldLight} !important; outline-offset: 2px; }
    [role="button"], [role="tab"], [role="radio"], [role="switch"] { user-select: none; cursor: pointer; }
    [aria-disabled="true"] { cursor: default; }
    * { scrollbar-width: thin; scrollbar-color: ${palette.surfaceHi} transparent; }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
    }
  `;
  document.head.appendChild(style);
}
