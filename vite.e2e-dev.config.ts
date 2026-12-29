import { defineConfig, mergeConfig, type Plugin } from 'vite';
import baseConfig from './vite.config';
import { devApi, proxyPath } from './e2e/dev/config';

// This configuration is only used by the isolated DEV smoke test server.
function restrictProxy(): Plugin {
  return {
    name: 'e2e-dev-proxy-policy',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (path !== proxyPath && !path.startsWith(`${proxyPath}/`)) return next();
        const target = path.slice(proxyPath.length);
        const allowed = (request.method === 'GET' && (target === '/user' || target === '/api/manage/contents')) ||
          (request.method === 'PUT' && target === '/user');
        if (!allowed) { response.statusCode = 403; response.end('DEV proxy request denied'); return; }
        next();
      });
    },
  };
}

export default defineConfig(async env => {
  const base = typeof baseConfig === 'function' ? await baseConfig(env) : baseConfig;
  return mergeConfig(base, {
    plugins: [restrictProxy()],
    server: {
      host: '::1', port: 4174, strictPort: true,
      proxy: {
        ['^/__dev_api(?:/|$)']: {
          target: devApi,
          changeOrigin: true,
          rewrite: path => path.slice(proxyPath.length),
          configure: proxy => proxy.on('proxyReq', request => { request.removeHeader('origin'); }),
        },
      },
    },
  });
});
