import { expect, type Page } from "@playwright/test";

export function address(key: string) {
  const url = process.env[key];
  if (!url || !/^https?:\/\//.test(url)) throw Error("Требуется " + key);
  return new URL(url).href;
}
// Выделенный Mailpit отдаёт новые письма первыми. Порядок его выдачи
// независимо проверяется по журналу отправителя и уникальным ID.
export async function mailbox(page: Page) {
  const result = await page.request.get(
    new URL("/api/v1/messages?limit=100", address("MAILPIT_URL")).href,
  );
  expect(result.ok()).toBe(true);
  const { messages, total } = (await result.json()) as { messages: Header[]; total: number };
  expect(messages).toHaveLength(total);
  return messages.reverse().map((item) => {
    expect(item.To).toHaveLength(1);
    expect(item.Cc ?? []).toHaveLength(0);
    expect(item.Bcc ?? []).toHaveLength(0);
    return { id: item.ID, recipient: item.To[0].Address };
  });
}
type Header = { ID: string; To: { Address: string }[]; Cc?: unknown[]; Bcc?: unknown[] };
async function messages(page: Page, email: string) {
  const url = new URL("/api/v1/search", address("MAILPIT_URL"));
  url.searchParams.set("query", "to:" + email);
  const response = await page.request.get(url.href);
  expect(response.ok()).toBe(true);
  const { messages } = (await response.json()) as { messages: Header[] };
  const found = messages.filter((m) => m.To.some((to) => to.Address === email));
  for (const item of found) {
    expect(item.To).toHaveLength(1);
    expect(item.Cc ?? []).toHaveLength(0);
    expect(item.Bcc ?? []).toHaveLength(0);
  }
  return found;
}
export async function deliveries(page: Page, email: string, ids: string[]) {
  const actual = (await messages(page, email)).map((m) => m.ID);
  expect(actual.sort()).toEqual([...ids].sort());
}
export async function latest(page: Page, email: string, id: string) {
  const items = await messages(page, email);
  expect(items.filter((m) => m.ID === id)).toHaveLength(1);
  const response = await page.request.get(
    new URL("/api/v1/message/" + id, address("MAILPIT_URL")).href,
  );
  expect(response.ok()).toBe(true);
  const message = await response.json();
  return { id, code: digits(message.Text || message.HTML) };
}
export function digits(text: string) {
  const codes = text.match(/\b[0-9]{6}\b/g);
  if (codes?.length !== 1) throw Error("Ожидается единственный шестизначный код");
  return codes[0];
}
