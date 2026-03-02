import { defineConfig } from "vite";
import { nitro } from "nitro/vite";

export default defineConfig({
  plugins: [
    nitro({
      serverDir: "./server",
      features: {
        websocket: true,
      },
    }),
  ],
  resolve: {
    tsconfigPaths: true
  }
});
