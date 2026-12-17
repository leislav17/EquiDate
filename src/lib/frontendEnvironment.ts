// The same Supabase project can serve both public and preview builds.
export function frontendEnvironment(
  hostname = window.location.hostname,
  context = import.meta.env?.VITE_NETLIFY_CONTEXT,
) {
  if (hostname === 'equidate.com.ar' || hostname === 'www.equidate.com.ar' ||
      hostname === 'equidatecal.netlify.app' || context === 'production') return 'production';

  if (context === 'branch-deploy' || context === 'deploy-preview' || context === 'dev' ||
      hostname === 'main--equidatecal.netlify.app' || hostname === 'localhost' ||
      hostname === '127.0.0.1' || hostname === '[::1]' || import.meta.env?.DEV) return 'test';

  return 'production';
}
