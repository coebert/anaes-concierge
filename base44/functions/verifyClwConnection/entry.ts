import { createClientFromRequest } from "npm:@base44/sdk@0.8.54";
import { secrets } from "base44:runtime";
import { verifyClwConnection } from "../../shared/verifyClwConnection.js";

export default async function (req) {
  return verifyClwConnection(req, {
    createClientFromRequest,
    getSecret: (name) => secrets.get(name),
    fetcher: fetch,
  });
}
