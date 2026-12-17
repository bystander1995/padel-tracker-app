/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />
declare const __APP_VERSION__: string;
declare module '@fontsource/*';

interface ImportMetaEnv {
  readonly VITE_APP_FLAVOUR?: string;
  readonly VITE_DB_NAME?: string;
  readonly VITE_APP_TITLE?: string;
}
