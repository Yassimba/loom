/** Linux limits the size of an environment variable, and a check gets the data in one. */
export const BODY_MAX = 100_000;

const bare = (json: string) => json.replace(/\s/g, "");

export function pretty(data: string): string {
  if (!isJson(data)) return data;
  const text = JSON.stringify(JSON.parse(data), null, 2);
  return bare(text) === bare(data) && new TextEncoder().encode(text).length <= BODY_MAX ? text : data;
}

export function isJson(data: string): boolean {
  try {
    JSON.parse(data);
    return true;
  } catch {
    return false;
  }
}

export function curlOf(url: string, data: string): string {
  return `curl -X POST '${url}' -H 'content-type: application/json' --data-raw '${data.replaceAll("'", "'\\''")}'`;
}
