import type { paths } from "@unhabit/contracts";
import createClient from "openapi-fetch";

export const api = createClient<paths>();

export function csrfHeaders(token: string) {
  return { "X-CSRF-Token": token };
}
