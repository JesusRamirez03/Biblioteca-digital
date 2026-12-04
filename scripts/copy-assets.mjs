import { cp, mkdir } from 'node:fs/promises';

await mkdir('dist/views', { recursive: true });
await mkdir('dist/public', { recursive: true });
await cp('src/views', 'dist/views', { recursive: true });
await cp('src/public', 'dist/public', { recursive: true });
console.log('Vistas EJS y archivos estáticos copiados a dist/.');
