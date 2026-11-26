import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerZIP } from '@electron-forge/maker-zip';
import { PublisherGitHub } from '@electron-forge/publisher-github';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

const config: ForgeConfig = {
  // Unsigned build: no osxSign / osxNotarize until the owner joins the Apple Developer Program.
  // Build with: npm run make -- --arch=universal --platform=darwin
  packagerConfig: {
    asar: true,
    name: 'Spec Vault',
    appBundleId: 'io.github.3sannasia.specvault',
    // Source: assets/icon/icon.svg. Forge adds the .icns extension on macOS.
    icon: 'assets/icon/icon',
  },
  rebuildConfig: {},
  hooks: {
    // Flipping fuses breaks Electron's ad-hoc signature, and Apple Silicon refuses to launch an
    // app whose signature is invalid. Re-sign the finished (possibly universal) app ad hoc.
    // This is the free "-" identity, not a Developer ID: Gatekeeper still asks the user to approve it.
    postPackage: async (_config, { platform, outputPaths }) => {
      if (platform !== 'darwin') return;
      for (const dir of outputPaths) {
        const app = path.join(dir, 'Spec Vault.app');
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], {
          stdio: 'inherit',
        });
      }
    },
  },
  makers: [new MakerDMG({}), new MakerZIP({}, ['darwin'])],
  publishers: [
    new PublisherGitHub({
      repository: { owner: '3sannasia', name: 'spec-vault' },
      draft: true,
    }),
  ],
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          // Object form keeps the output names main.cjs / preload.cjs (both sources are index.ts).
          entry: { main: 'src/main/index.ts' },
          config: 'config/vite.main.config.mts',
          target: 'main',
        },
        {
          entry: { preload: 'src/preload/index.ts' },
          config: 'config/vite.preload.config.mts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'config/vite.renderer.config.mts',
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      // The plugin would ad-hoc re-sign only the arm64 slice of a universal build, adding
      // _CodeSignature files the x64 slice lacks, and the universal merge then fails.
      // The postPackage hook above signs the merged app instead.
      resetAdHocDarwinSignature: false,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
