// ブラウザ(Service Worker)用。起動方法は docs/api/README.md「モック」を参照。
import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";

export const worker = setupWorker(...handlers);
