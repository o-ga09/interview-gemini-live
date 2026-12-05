// Vitest(Node)用。`mocks/handlers.test.ts` のように setupServer を起動して使う。
import { setupServer } from "msw/node";
import { handlers } from "./handlers";

export const server = setupServer(...handlers);
