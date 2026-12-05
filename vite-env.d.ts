/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SAANKO_WHATSAPP_NUMBER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
