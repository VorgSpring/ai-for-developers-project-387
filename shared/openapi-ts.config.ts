import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  // Without the leading "./" the path is taken for a Hey API registry project.
  input: './openapi/openapi.yaml',
  output: { path: 'src/generated', indexFile: false },
  plugins: ['@hey-api/typescript', 'zod'],
});
