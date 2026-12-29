// What goes to a webhook, as people read and send it.

/** A larger one would not fit the environment of a check on Linux. */
export const BODY_MAX = 100_000;

const bare = (json: string) => json.replace(/\s/g, "");

/** JSON as people read it. Other text stays as it is, as does JSON that would change (a very large number) or grow too large to send. */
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

/** The command that sends `data` to `url`. In a shell's single quotes only the quote itself needs care. */
export function curlOf(url: string, data: string): string {
  return `curl -X POST '${url}' -H 'content-type: application/json' --data-raw '${data.replaceAll("'", "'\\''")}'`;
}
