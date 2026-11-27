import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  define: {
    'process.env.SPEC_VAULT_GITHUB_CLIENT_ID': JSON.stringify(
      process.env.SPEC_VAULT_GITHUB_CLIENT_ID ?? '',
    ),
    'process.env.SPEC_VAULT_GITHUB_APP_SLUG': JSON.stringify(
      process.env.SPEC_VAULT_GITHUB_APP_SLUG ?? '',
    ),
  },
});
