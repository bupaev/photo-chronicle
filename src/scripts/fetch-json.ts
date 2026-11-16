/**
 * Fetches a JSON file and decodes it. Rejects when the request fails, the status is not OK or
 * the body is not JSON; each caller decides how a failure looks to the visitor.
 */
export async function fetchJson<T>(url: string, decode: (data: unknown) => T): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return decode(await response.json());
}
