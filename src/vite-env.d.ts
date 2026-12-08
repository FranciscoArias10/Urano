/// <reference types="vite/client" />

declare module '*?raw' {
  const content: string;
  export default content;
}

/** Version from package.json, injected by Vite at build time. */
declare const __URANO_VERSION__: string;
