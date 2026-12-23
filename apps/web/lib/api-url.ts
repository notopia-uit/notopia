export function getApiUrl(): string {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) throw new Error('API_URL is not set');
  return new URL(apiUrl.includes('://') ? apiUrl : `http://${apiUrl}`).origin;
}
