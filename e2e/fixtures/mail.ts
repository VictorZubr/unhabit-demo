import { expect, type Page } from "@playwright/test";

export function address(key: string) {
  const url = process.env[key];
  if (!url || !/^https?:\/\//.test(url)) throw Error("Требуется " + key);
  return new URL(url).href;
}
type Header = { ID: string; To: { Address: string }[] };
async function messages(page: Page, email: string) {
  const url = new URL("/api/v1/search", address("MAILPIT_URL"));
  url.searchParams.set("query", "to:" + email);
  const response = await page.request.get(url.href);
  expect(response.ok()).toBe(true);
  const { messages } = (await response.json()) as { messages: Header[] };
  return messages.filter((m) => m.To.some((to) => to.Address === email));
}
export async function deliveries(page: Page, email: string, count: number) {
  await expect.poll(async () => (await messages(page, email)).length).toBe(count);
}
export async function latest(page: Page, email: string, previous?: string) {
  let header: Header | undefined;
  await expect
    .poll(async () => {
      const items = await messages(page, email);
      header = items[0];
      return Boolean(header && header.ID !== previous);
    })
    .toBe(true);
  const id = header!.ID;
  const response = await page.request.get(
    new URL("/api/v1/message/" + id, address("MAILPIT_URL")).href,
  );
  expect(response.ok()).toBe(true);
  const message = await response.json();
  return { id, code: digits(message.Text || message.HTML) };
}
export function digits(text: string) {
  const code = text.match(/\b[0-9]{6}\b/)?.[0];
  if (!code) throw Error("Нет шестизначного кода");
  return code;
}
