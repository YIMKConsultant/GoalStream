/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the GoalStream backend (ftb_be), e.g. http://localhost:3000 */
  readonly VITE_API_URL?: string;
  /** "true" outlines empty ad slots with their size — for layout work only. */
  readonly VITE_AD_PLACEHOLDERS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
