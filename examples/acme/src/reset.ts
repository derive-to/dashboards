// Deletes the sample database; the next start seeds it again.
//
//   pnpm --filter example-acme db:reset
import { resetDatabase } from "./db.ts";

resetDatabase();
